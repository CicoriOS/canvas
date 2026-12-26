use crate::{
    auth,
    collector::{Context, Package, redact},
    i18n::Lang,
    pow, routes,
};
use chrono::{DateTime, Utc};
use reqwest::{
    StatusCode, Url,
    blocking::{Body, Client, ClientBuilder, Response},
    header::{HeaderMap, HeaderName, HeaderValue},
};
use serde::Deserialize;
use serde_json::{Value, json};
use std::{
    collections::BTreeMap,
    fs::{File, OpenOptions},
    future::pending,
    io::{Read, Write},
    path::Path,
    sync::{Arc, atomic::{AtomicBool, Ordering}},
    time::Duration,
};
use tower::filter::AsyncFilterLayer;

#[derive(Clone, Copy, Debug)]
pub struct Failure {
    zh: &'static str,
    en: &'static str,
    status: Option<StatusCode>,
    code: Option<&'static str>,
}

impl Failure {
    pub const fn new(zh: &'static str, en: &'static str) -> Self {
        Self { zh, en, status: None, code: None }
    }

    pub fn with_status(mut self, status: StatusCode) -> Self {
        self.status = Some(status);
        self
    }

    pub fn message(self, lang: Lang) -> String {
        let text = match self.status {
            Some(StatusCode::UNAUTHORIZED) => lang.pick(
                "登录已失效。请重启桌面端并重新登录。",
                "Your login expired. Restart Desktop and sign in again.",
            ),
            Some(StatusCode::TOO_MANY_REQUESTS) => lang.pick(
                "当前上报已达限额。请稍后重试。",
                "The report limit has been reached. Try again later.",
            ),
            _ => lang.pick(self.zh, self.en),
        };
        match (self.status, self.code) {
            (Some(status), Some(code)) => format!("{text} (HTTP {}, {code})", status.as_u16()),
            (Some(status), None) => format!("{text} (HTTP {})", status.as_u16()),
            (None, _) => text.to_owned(),
        }
    }
}

const PRESIGN_FAILED: Failure = Failure::new(
    "无法取得上传链接。请检查网络后重试。",
    "Could not get an upload link. Check your connection and retry.",
);
const INVALID_RISK_PROOF: Failure = Failure {
    code: Some("invalid_risk_proof"),
    ..Failure::new(
        "无法取得上传链接：安全校验未通过。请重试；若仍失败，请联系支持人员。",
        "Could not get an upload link: the security check failed. Retry, or contact support if it keeps failing.",
    )
};
const DESKTOP_REQUIRED: Failure = Failure::new(
    "此登录不能提交崩溃报告。请重启桌面端并使用桌面端重新登录。",
    "This login cannot submit crash reports. Restart and sign in using Cicori Canvas.",
);
const PUT_FAILED: Failure = Failure::new(
    "无法上传诊断包。请检查网络后重试。",
    "Could not upload the diagnostics. Check your connection and retry.",
);
const COMPLETE_FAILED: Failure = Failure::new(
    "诊断包已上传，但未能确认工单。请重试以完成上报。",
    "Diagnostics were uploaded, but the ticket could not be confirmed. Retry to finish submitting.",
);
const UPLOAD_EXPIRED: Failure = Failure::new(
    "上传会话已失效。请检查是否已收到工单，再重试上传。",
    "The upload session is no longer available. Check whether a ticket was created before uploading again.",
);
const INVALID_REPLY: Failure = Failure::new(
    "上报服务返回无效响应。请重试，或联系支持人员。",
    "The reporting service returned an invalid response. Retry or contact support.",
);
const ACCOUNT_CHANGED: Failure = Failure::new(
    "账号服务器已更改。请重启桌面端后重新上报。",
    "The account server changed. Restart Desktop before submitting again.",
);

#[derive(Deserialize)]
struct Presigned {
    report_id: String,
    upload_url: Url,
    expires_at: DateTime<Utc>,
    submit_expires_at: DateTime<Utc>,
    required_headers: BTreeMap<String, String>,
}

struct UploadSpec<'a> {
    report_id: Option<&'a str>,
    size: u64,
    sha256: &'a str,
    content_md5: &'a str,
}

#[derive(Deserialize)]
struct Receipt {
    ticket_no: String,
}

#[derive(Default)]
pub struct Progress {
    pending: Option<Pending>,
    origins: Vec<Url>,
}

impl Progress {
    fn route_number(&mut self, origin: &Url) -> usize {
        if let Some(index) = self.origins.iter().position(|seen| seen == origin) {
            return index + 1;
        }
        self.origins.push(origin.clone());
        self.origins.len()
    }
}

struct Trace(Option<File>);

impl Trace {
    fn open(directory: &Path) -> Self {
        Self(OpenOptions::new().create(true).append(true).open(directory.join("crash-reporter.log")).ok())
    }

    fn record(&self, stage: &'static str, route: Option<usize>, status: Option<StatusCode>, code: Option<&'static str>) {
        let Some(mut file) = self.0.as_ref() else { return };
        let _ = write!(file, "{} pid={} report route stage={stage} ", Utc::now(), std::process::id());
        if let Some(route) = route {
            let _ = write!(file, "mode=native route={route} ");
        } else {
            let _ = write!(file, "mode=object-storage route=- ");
        }
        if let Some(status) = status {
            let _ = write!(file, "status={}", status.as_u16());
        } else {
            let _ = write!(file, "status=-");
        }
        let _ = writeln!(file, " code={}", code.unwrap_or("-"));
    }
}

struct Pending {
    /// The credential's logical origin, so a login that changed underneath this upload is detected.
    login: Url,
    /// The candidate this upload's presign went through; complete must return to the same server.
    origin: Url,
    route: usize,
    report_id: String,
    uploaded: bool,
}

fn http_client() -> ClientBuilder {
    Client::builder()
        .connect_timeout(Duration::from_secs(10))
        .timeout(Duration::from_secs(20))
        .redirect(reqwest::redirect::Policy::none())
        .user_agent(HeaderValue::from_static(concat!("Cicori-Canvas-Crash-Reporter/", env!("CARGO_PKG_VERSION"))))
}

fn presign_client(builder: ClientBuilder) -> Result<Client, reqwest::Error> {
    // Scope one reqwest pool to one challenge/presign pair and let its normal proxy and TLS
    // connector run only once. If the pool cannot reuse that socket, it must not redial.
    let dial_started = Arc::new(AtomicBool::new(false));
    builder
        .retry(reqwest::retry::never())
        .connector_layer(AsyncFilterLayer::new(move |request| {
            let already_started = dial_started.swap(true, Ordering::Relaxed);
            async move {
                if already_started {
                    // The pool races checkout against dialing. Don't fail the race while the
                    // first connection is still being returned to the pool; let timeout bound it.
                    pending().await
                } else {
                    Ok::<_, tower::BoxError>(request)
                }
            }
        }))
        .build()
}

pub fn submit(
    context: &Context,
    package: &Package,
    subject: &str,
    note: &str,
    lang: Lang,
    progress: &mut Progress,
) -> Result<String, Failure> {
    let trace = Trace::open(&context.log_dir);
    let http = http_client().build().map_err(|_| PRESIGN_FAILED)?;
    let mut login = auth::credential(context, &http, None)?;
    let mut refreshed = false;

    if progress.pending.as_ref().is_some_and(|pending| pending.login != login.base) {
        return Err(ACCOUNT_CHANGED);
    }
    if progress.pending.as_ref().is_none_or(|pending| !pending.uploaded) {
        let origin = progress.pending.as_ref().map(|pending| pending.origin.clone())
            .or_else(|| routes::select(&http)).ok_or(PRESIGN_FAILED)?;
        let route = progress.route_number(&origin);
        let spec = UploadSpec {
            report_id: progress.pending.as_ref().map(|pending| pending.report_id.as_str()),
            size: package.size,
            sha256: &package.sha256,
            content_md5: &package.content_md5,
        };
        let mut result = presign(http_client(), &origin, &login.access_token, &spec, &trace, route);
        if is_unauthorized(&result) {
            let renewed = auth::credential(context, &http, Some(&login.access_token))?;
            if renewed.base != login.base { return Err(ACCOUNT_CHANGED); }
            login = renewed;
            refreshed = true;
            result = presign(http_client(), &origin, &login.access_token, &spec, &trace, route);
        }
        if result.as_ref().is_err_and(|failure| failure.code == Some("report_upload_not_found")) {
            progress.pending = None;
        }
        let signed = result?;
        // Keep only the reference if PUT fails. Retrying gets a fresh short
        // signature for this exact package, not a second quota reservation.
        let pending = progress.pending.insert(Pending {
            login: login.base.clone(), origin, route, report_id: signed.report_id, uploaded: false,
        });
        upload(&http, signed.upload_url, signed.required_headers, package, &trace)?;
        pending.uploaded = true;
    }
    let pending = progress.pending.as_ref().expect("an uploaded report");

    let body = if note.trim().is_empty() {
        lang.pick("Cicori Canvas 非正常退出。诊断包已附于工单。", "Cicori Canvas exited unexpectedly. Diagnostics are attached.").to_owned()
    } else {
        redact(note.trim())
    };
    let ticket = json!({
        "subject": redact(subject.trim()),
        "category": "crash",
        "body": body,
    });
    let mut result = complete(&http, pending, &login.access_token, &ticket, &trace);
    if is_unauthorized(&result) && !refreshed {
        login = auth::credential(context, &http, Some(&login.access_token))?;
        if login.base != pending.login {
            return Err(ACCOUNT_CHANGED);
        }
        // The report record was created through `pending.origin`; complete must reach that same server.
        result = complete(&http, pending, &login.access_token, &ticket, &trace);
    }
    if result.as_ref().is_err_and(|failure| failure.code == Some("report_upload_not_found")) {
        progress.pending = None;
    }
    result
}

fn is_unauthorized<T>(result: &Result<T, Failure>) -> bool {
    result.as_ref().is_err_and(|failure| failure.status == Some(StatusCode::UNAUTHORIZED))
}

fn presign(
    builder: ClientBuilder,
    origin: &Url,
    access_token: &str,
    spec: &UploadSpec<'_>,
    trace: &Trace,
    route: usize,
) -> Result<Presigned, Failure> {
    let http = presign_client(builder).map_err(|_| PRESIGN_FAILED)?;
    let stage = if spec.report_id.is_some() { "renew" } else { "presign" };
    let proof = pow::solve(&http, origin, |status| trace.record("challenge", Some(route), status, None))?;
    let response = http.post(origin.join("/cgi/client/reports/presign").expect("absolute API path"))
        .bearer_auth(access_token)
        .json(&json!({
            "report_type": "crash",
            "report_id": spec.report_id,
            "size_bytes": spec.size,
            "sha256": spec.sha256,
            "content_md5": spec.content_md5,
            "risk": proof,
        }))
        .send();
    let Ok(response) = response else {
        trace.record(stage, Some(route), None, None);
        return Err(PRESIGN_FAILED);
    };
    let status = response.status();
    if !status.is_success() {
        let failure = presign_failure(status, response);
        trace.record(stage, Some(route), Some(status), failure.code);
        return Err(failure);
    }
    trace.record(stage, Some(route), Some(status), None);
    let signed: Presigned = response.json().map_err(|_| INVALID_REPLY)?;
    if signed.report_id.is_empty()
        || signed.report_id.len() > 128
        || spec.report_id.is_some_and(|id| id != signed.report_id)
        || signed.expires_at <= Utc::now() || signed.submit_expires_at <= Utc::now()
        || !signed.report_id.bytes().all(|byte| byte.is_ascii_alphanumeric() || matches!(byte, b'-' | b'_'))
        || !routes::trusted_transport(&signed.upload_url) || signed.upload_url.fragment().is_some()
    {
        return Err(INVALID_REPLY);
    }
    Ok(signed)
}

pub fn api_error_code(body: impl Read) -> Option<String> {
    #[derive(Deserialize)]
    struct ErrorReply {
        error: ErrorCode,
    }
    #[derive(Deserialize)]
    struct ErrorCode {
        code: String,
    }
    serde_json::from_reader::<_, ErrorReply>(body.take(4096)).ok().map(|reply| reply.error.code)
}

fn presign_failure(status: StatusCode, body: impl Read) -> Failure {
    // Only interpret known codes on their expected statuses; never display server-provided text.
    let failure = if matches!(status, StatusCode::BAD_REQUEST | StatusCode::FORBIDDEN | StatusCode::NOT_FOUND) {
        match (status, api_error_code(body).as_deref()) {
            (StatusCode::NOT_FOUND, Some("report_upload_not_found")) =>
                Failure { code: Some("report_upload_not_found"), ..UPLOAD_EXPIRED },
            (StatusCode::BAD_REQUEST, Some("invalid_risk_proof")) => INVALID_RISK_PROOF,
            (StatusCode::FORBIDDEN, Some("crash_report_desktop_only")) => DESKTOP_REQUIRED,
            _ => PRESIGN_FAILED,
        }
    } else {
        PRESIGN_FAILED
    };
    failure.with_status(status)
}

fn upload_headers(
    signed: &BTreeMap<String, String>, size: u64, sha256: &str, md5: &str,
) -> Result<HeaderMap, Failure> {
    let mut headers = HeaderMap::with_capacity(3);
    for (name, value) in signed {
        let name = HeaderName::from_bytes(name.as_bytes()).map_err(|_| INVALID_REPLY)?;
        let valid = match name.as_str() {
            "content-type" => value == "application/gzip",
            "content-length" => value == itoa::Buffer::new().format(size),
            "x-amz-checksum-sha256" => value == sha256,
            "content-md5" => value == md5,
            _ => false,
        };
        if !valid || headers.contains_key(&name) {
            return Err(INVALID_REPLY);
        }
        headers.insert(name, HeaderValue::from_str(value).map_err(|_| INVALID_REPLY)?);
    }
    if !headers.contains_key("content-type") || !headers.contains_key("content-length")
        || headers.contains_key("content-md5") == headers.contains_key("x-amz-checksum-sha256")
    {
        return Err(INVALID_REPLY);
    }
    Ok(headers)
}

fn upload(
    http: &Client, url: Url, signed: BTreeMap<String, String>, package: &Package, trace: &Trace,
) -> Result<(), Failure> {
    let headers = upload_headers(&signed, package.size, &package.checksum_sha256, &package.content_md5)?;
    let data = package.open().map_err(|_| PUT_FAILED)?;
    let response = http.put(url)
        .timeout(Duration::from_secs(150))
        .headers(headers)
        .body(Body::sized(data, package.size))
        .send();
    trace.record("upload", None, response.as_ref().ok().map(Response::status), None);
    let response = response.map_err(|_| PUT_FAILED)?;
    checked(response, PUT_FAILED)?;
    Ok(())
}

fn complete(http: &Client, pending: &Pending, access_token: &str, ticket: &Value, trace: &Trace) -> Result<String, Failure> {
    let id = &pending.report_id;
    let response = http.post(pending.origin.join(&format!("/cgi/client/reports/{id}/complete")).expect("validated report ID"))
        .bearer_auth(access_token)
        .json(ticket)
        .send();
    let response = response.map_err(|_| {
        trace.record("complete", Some(pending.route), None, None);
        COMPLETE_FAILED
    })?;
    let status = response.status();
    if !status.is_success() {
        let (stage, failure) = match (status, api_error_code(response).as_deref()) {
            (StatusCode::NOT_FOUND, Some("report_upload_not_found")) =>
                ("complete", Failure { code: Some("report_upload_not_found"), ..UPLOAD_EXPIRED }),
            (StatusCode::CONFLICT, Some("report_upload_unverified")) =>
                ("verification", Failure { code: Some("report_upload_unverified"), ..COMPLETE_FAILED }),
            (StatusCode::SERVICE_UNAVAILABLE, Some("report_verification_unavailable")) =>
                ("verification", Failure { code: Some("report_verification_unavailable"), ..COMPLETE_FAILED }),
            _ => ("complete", COMPLETE_FAILED),
        };
        trace.record(stage, Some(pending.route), Some(status), failure.code);
        return Err(failure.with_status(status));
    }
    trace.record("complete", Some(pending.route), Some(status), None);
    let receipt: Receipt = response.json().map_err(|_| INVALID_REPLY)?;
    if receipt.ticket_no.trim().is_empty() {
        return Err(INVALID_REPLY);
    }
    Ok(receipt.ticket_no)
}

fn checked(response: Response, failure: Failure) -> Result<Response, Failure> {
    let status = response.status();
    if status.is_success() { Ok(response) } else { Err(failure.with_status(status)) }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::{
        io::{BufRead, BufReader, ErrorKind},
        net::{TcpListener, TcpStream},
        thread,
        time::Instant,
    };

    fn accept(listener: &TcpListener) -> TcpStream {
        listener.set_nonblocking(true).unwrap();
        let deadline = Instant::now() + Duration::from_secs(2);
        loop {
            match listener.accept() {
                Ok((socket, _)) => {
                    socket.set_nonblocking(false).unwrap();
                    socket.set_read_timeout(Some(Duration::from_secs(2))).unwrap();
                    return socket;
                }
                Err(error) if error.kind() == ErrorKind::WouldBlock && Instant::now() < deadline => {
                    thread::sleep(Duration::from_millis(1));
                }
                Err(error) => panic!("could not accept the first connection: {error}"),
            }
        }
    }

    fn read_post(request: &mut BufReader<TcpStream>, path: &str, auth: Option<&str>) -> Value {
        let mut line = String::new();
        request.read_line(&mut line).unwrap();
        assert_eq!(line.trim_end(), format!("POST {path} HTTP/1.1"));
        let mut content_length = None;
        let mut authorization = None;
        loop {
            line.clear();
            assert_ne!(request.read_line(&mut line).unwrap(), 0);
            if line == "\r\n" {
                break;
            }
            let (name, value) = line.split_once(':').unwrap();
            if name.eq_ignore_ascii_case("content-length") {
                content_length = Some(value.trim().parse().unwrap());
            } else if name.eq_ignore_ascii_case("authorization") {
                authorization = Some(value.trim().to_owned());
            }
        }
        assert_eq!(authorization.as_deref(), auth);
        let mut body = vec![0; content_length.unwrap()];
        request.read_exact(&mut body).unwrap();
        serde_json::from_slice(&body).unwrap()
    }

    #[test]
    fn signed_put_must_match_exactly_one_local_checksum() {
        let mut headers = BTreeMap::from([
            ("Content-Type".into(), "application/gzip".into()),
            ("Content-Length".into(), "123".into()),
            ("Content-MD5".into(), "md5".into()),
        ]);
        assert!(upload_headers(&headers, 123, "sha", "md5").is_ok());
        assert!(upload_headers(&headers, 123, "sha", "wrong").is_err());
        headers.insert("x-amz-checksum-sha256".into(), "sha".into());
        assert!(upload_headers(&headers, 123, "sha", "md5").is_err());
        headers.remove("Content-MD5");
        assert!(upload_headers(&headers, 123, "sha", "md5").is_ok());
        assert!(upload_headers(&headers, 123, "wrong", "md5").is_err());
        assert!(upload_headers(&headers, 124, "sha", "md5").is_err());
        headers.insert("Authorization".into(), "extra".into());
        assert!(upload_headers(&headers, 123, "sha", "md5").is_err());
    }

    #[test]
    fn presign_pair_never_uses_a_second_connection() {
        #[derive(Clone, Copy, Debug, PartialEq, Eq)]
        enum End {
            Success,
            CloseAfterChallenge,
            CloseAfterPresign,
        }

        for end in [End::Success, End::CloseAfterChallenge, End::CloseAfterPresign] {
            let listener = TcpListener::bind("127.0.0.1:0").unwrap();
            let origin = Url::parse(&format!("http://{}", listener.local_addr().unwrap())).unwrap();
            let server = thread::spawn(move || {
                let mut request = BufReader::new(accept(&listener));
                assert_eq!(read_post(&mut request, "/cgi/risk/challenge", None), json!({"action": "support_ticket"}));
                let expires_at = Utc::now() + chrono::TimeDelta::seconds(60);
                let challenge = json!({"challenge": "bound", "difficulty": 0, "expires_at": expires_at}).to_string();
                let close = if end == End::CloseAfterChallenge { "Connection: close\r\n" } else { "" };
                write!(request.get_mut(), "HTTP/1.1 200 OK\r\nContent-Length: {}\r\n{close}\r\n{challenge}", challenge.len()).unwrap();

                if end != End::CloseAfterChallenge {
                    let body = read_post(&mut request, "/cgi/client/reports/presign", Some("Bearer test"));
                    assert_eq!(body["risk"]["challenge"], "bound");
                    assert_eq!(body["risk"]["nonce"], "0");
                    assert_eq!(body["size_bytes"], 123);
                    assert_eq!(body["content_md5"], "kAFQmDzST7DWlj99KOF/cg==");
                    assert_eq!(body["report_id"], "report");
                    if end == End::Success {
                        let reply = json!({
                            "report_id": "report",
                            "upload_url": "https://objects.example.test/upload",
                            "expires_at": expires_at,
                            "submit_expires_at": expires_at + chrono::TimeDelta::minutes(30),
                            "required_headers": {},
                        }).to_string();
                        write!(request.get_mut(), "HTTP/1.1 201 Created\r\nContent-Length: {}\r\n\r\n{reply}", reply.len()).unwrap();
                    }
                }
                listener
            });

            let result = presign(
                http_client().no_proxy().timeout(Duration::from_secs(1)),
                &origin, "test", &UploadSpec {
                    report_id: Some("report"), size: 123, sha256: "hash", content_md5: "kAFQmDzST7DWlj99KOF/cg==",
                }, &Trace(None), 1,
            );
            let listener = server.join().unwrap();
            assert!(
                matches!(listener.accept(), Err(error) if error.kind() == ErrorKind::WouldBlock),
                "opened a second connection in {end:?}",
            );
            if end == End::Success {
                assert_eq!(result.unwrap().report_id, "report");
            } else {
                let Err(failure) = result else { panic!("unexpected success after {end:?}") };
                assert_eq!(failure.en, PRESIGN_FAILED.en);
                assert_eq!(failure.status, None);
            }
        }
    }

    #[test]
    fn records_a_rejected_challenge_without_logging_server_data() {
        let dir = tempfile::tempdir().unwrap();
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let origin = Url::parse(&format!("http://{}", listener.local_addr().unwrap())).unwrap();
        let server = thread::spawn(move || {
            let mut request = BufReader::new(accept(&listener));
            read_post(&mut request, "/cgi/risk/challenge", None);
            request.get_mut().write_all(b"HTTP/1.1 429 Too Many Requests\r\nContent-Length: 7\r\nConnection: close\r\n\r\nprivate").unwrap();
        });

        let mut progress = Progress::default();
        let route = progress.route_number(&origin);
        let trace = Trace::open(dir.path());
        let http = presign_client(http_client().no_proxy().timeout(Duration::from_secs(2))).unwrap();
        let result = pow::solve(&http, &origin, |status| trace.record("challenge", Some(route), status, None));
        let Err(failure) = result else { panic!("the challenge should have been rejected") };
        assert_eq!(failure.status, Some(StatusCode::TOO_MANY_REQUESTS));
        server.join().unwrap();
        let log = std::fs::read_to_string(dir.path().join("crash-reporter.log")).unwrap();
        assert_eq!(
            log.split_once(" report route ").unwrap().1,
            "stage=challenge mode=native route=1 status=429 code=-\n"
        );
    }

    #[test]
    fn presign_risk_failure_shows_stage_status_and_only_known_code() {
        let body = br#"{"error":{"code":"invalid_risk_proof","message":"https://example.test/?token=private"}}"#;
        let failure = presign_failure(StatusCode::BAD_REQUEST, &body[..]);
        assert_eq!(
            failure.message(Lang::En),
            "Could not get an upload link: the security check failed. Retry, or contact support if it keeps failing. (HTTP 400, invalid_risk_proof)"
        );
        assert_eq!(
            failure.message(Lang::Zh),
            "无法取得上传链接：安全校验未通过。请重试；若仍失败，请联系支持人员。 (HTTP 400, invalid_risk_proof)"
        );

        let body = br#"{"error":{"code":"private"}}"#;
        assert_eq!(
            presign_failure(StatusCode::BAD_REQUEST, &body[..]).message(Lang::En),
            "Could not get an upload link. Check your connection and retry. (HTTP 400)"
        );
    }

    #[test]
    fn presign_auth_failures_keep_existing_behavior() {
        let body = br#"{"error":{"code":"crash_report_desktop_only"}}"#;
        assert_eq!(
            presign_failure(StatusCode::FORBIDDEN, &body[..]).message(Lang::En),
            "This login cannot submit crash reports. Restart and sign in using Cicori Canvas. (HTTP 403)"
        );
        assert!(is_unauthorized(&Err::<(), _>(presign_failure(StatusCode::UNAUTHORIZED, &body[..]))));
    }
}
