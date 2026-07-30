use serde::Serialize;

#[derive(thiserror::Error, Debug, Serialize)]
pub enum AppError {
    #[error("config error: {0}")]
    Config(String),
    #[error("keychain error: {0}")]
    Keychain(String),
    #[error("tunnel error: {0}")]
    Tunnel(String),
    #[error("port {0} already in use")]
    PortInUse(u16),
    #[error("not found: {0}")]
    NotFound(String),
}

impl From<AppError> for String {
    fn from(e: AppError) -> Self {
        e.to_string()
    }
}
