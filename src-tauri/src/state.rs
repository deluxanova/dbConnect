use std::collections::HashMap;
use std::sync::Mutex;

use crate::config::AppConfig;
use crate::tunnel::TunnelHandle;

pub struct AppState {
    pub config: Mutex<AppConfig>,
    pub tunnels: Mutex<HashMap<String, TunnelHandle>>,
}

impl AppState {
    pub fn new(config: AppConfig) -> Self {
        Self {
            config: Mutex::new(config),
            tunnels: Mutex::new(HashMap::new()),
        }
    }
}
