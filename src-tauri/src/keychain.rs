use crate::error::AppError;

const SERVICE: &str = "db-connect";

fn account(connection_id: &str, field: &str) -> String {
    format!("{connection_id}:{field}")
}

pub fn set_secret(connection_id: &str, field: &str, value: &str) -> Result<(), AppError> {
    let entry = keyring::Entry::new(SERVICE, &account(connection_id, field))
        .map_err(|e| AppError::Keychain(e.to_string()))?;
    entry
        .set_password(value)
        .map_err(|e| AppError::Keychain(e.to_string()))
}

pub fn get_secret(connection_id: &str, field: &str) -> Result<Option<String>, AppError> {
    let entry = keyring::Entry::new(SERVICE, &account(connection_id, field))
        .map_err(|e| AppError::Keychain(e.to_string()))?;
    match entry.get_password() {
        Ok(value) => Ok(Some(value)),
        Err(keyring::Error::NoEntry) => Ok(None),
        Err(e) => Err(AppError::Keychain(e.to_string())),
    }
}

pub fn delete_secret(connection_id: &str, field: &str) -> Result<(), AppError> {
    let entry = keyring::Entry::new(SERVICE, &account(connection_id, field))
        .map_err(|e| AppError::Keychain(e.to_string()))?;
    match entry.delete_credential() {
        Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
        Err(e) => Err(AppError::Keychain(e.to_string())),
    }
}
