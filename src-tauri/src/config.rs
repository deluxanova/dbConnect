use serde::{Deserialize, Serialize};
use std::fs;
use std::path::PathBuf;

use crate::error::AppError;

#[derive(Serialize, Deserialize, Clone, Default)]
#[serde(rename_all = "camelCase")]
pub struct AppSettings {
    #[serde(default)]
    pub ssh_username: String,
}

#[derive(Serialize, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct Environment {
    pub id: String,
    pub name: String,
    pub color: String,
    pub bastion_host: String,
    pub bastion_port: Option<u16>,
}

#[derive(Serialize, Deserialize, Clone, Default)]
#[serde(rename_all = "camelCase")]
pub struct SshConfig {
    pub identity_file: Option<String>,
}

#[derive(Serialize, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct PostgresCreds {
    /// RDS/DB hostname reachable *from the bastion* — used only to build the ssh -L target,
    /// never shown in the credentials popover (that shows the app-facing POSTGRES_URL instead).
    pub remote_db_host: String,
    pub remote_db_port: u16,
    pub postgres_database: String,
    pub postgres_pool_size: u32,
    pub postgres_user: String,
    // postgres_password intentionally absent — Keychain only, never persisted here
}

#[derive(Serialize, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct ElasticsearchCreds {
    /// Elasticsearch hostname reachable *from the bastion* — used only to build the ssh -L target.
    pub remote_es_host: String,
    pub remote_es_port: u16,
    pub es_username: String,
    // es_password intentionally absent — Keychain only, never persisted here
}

#[derive(Serialize, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct MongoCreds {
    /// MongoDB instance hostname/IP reachable *from the bastion* — used only to build the ssh -L target.
    pub remote_mongo_host: String,
    pub remote_mongo_port: u16,
    pub mongo_database: String,
    pub mongo_username: String,
    // mongo_password intentionally absent — Keychain only, never persisted here
}

#[derive(Serialize, Deserialize, Clone, Copy, PartialEq, Eq, Debug)]
#[serde(rename_all = "camelCase")]
pub enum ClickHouseConnectionMode {
    Direct,
    Bastion,
}

#[derive(Serialize, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct ClickHouseBastionConfig {
    /// PEM/identity file for the *interactive* bastion login used to run kubectl —
    /// deliberately separate from `SshConfig.identity_file` (the ssh -L tunnel's key).
    pub pem_file: String,
    #[serde(default = "default_bastion_ssh_user")]
    pub bastion_ssh_user: String,
    #[serde(default = "default_k8s_service")]
    pub k8s_service: String,
    pub k8s_service_port: u16,
}

fn default_bastion_ssh_user() -> String {
    "ubuntu".into()
}

fn default_k8s_service() -> String {
    "rmn-clickhouse".into()
}

#[derive(Serialize, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct ClickHouseCreds {
    pub mode: ClickHouseConnectionMode,
    /// ClickHouse instance host/IP reachable *from the bastion* — used only to build the
    /// ssh -L target. Only relevant in Direct mode; Bastion mode always targets `localhost`
    /// on the bastion (the far end of its own kubectl port-forward).
    #[serde(default)]
    pub remote_ch_host: Option<String>,
    /// The tunnel's target port. In Direct mode this is the ClickHouse instance's own port;
    /// in Bastion mode it's the bastion-local port shared with the remote kubectl port-forward.
    pub remote_ch_port: u16,
    pub clickhouse_user: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub bastion: Option<ClickHouseBastionConfig>,
    // clickhouse_password intentionally absent — Keychain only, never persisted here
}

#[derive(Serialize, Deserialize, Clone)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum ConnectionCreds {
    #[serde(rename = "postgres")]
    Postgres(PostgresCreds),
    #[serde(rename = "elasticsearch")]
    Elasticsearch(ElasticsearchCreds),
    #[serde(rename = "mongodb")]
    Mongo(MongoCreds),
    #[serde(rename = "clickhouse")]
    ClickHouse(ClickHouseCreds),
}

impl ConnectionCreds {
    /// The (host, port) reachable *from the bastion* — used to build the ssh -L target,
    /// regardless of which service this connection tunnels to.
    pub fn tunnel_target(&self) -> (&str, u16) {
        match self {
            ConnectionCreds::Postgres(c) => (&c.remote_db_host, c.remote_db_port),
            ConnectionCreds::Elasticsearch(c) => (&c.remote_es_host, c.remote_es_port),
            ConnectionCreds::Mongo(c) => (&c.remote_mongo_host, c.remote_mongo_port),
            ConnectionCreds::ClickHouse(c) => match c.mode {
                ClickHouseConnectionMode::Direct => {
                    (c.remote_ch_host.as_deref().unwrap_or(""), c.remote_ch_port)
                }
                ClickHouseConnectionMode::Bastion => ("localhost", c.remote_ch_port),
            },
        }
    }

    /// Keychain field name for this connection type's single secret (password/API key).
    pub fn password_field(&self) -> &'static str {
        match self {
            ConnectionCreds::Postgres(_) => "postgres_password",
            ConnectionCreds::Elasticsearch(_) => "elasticsearch_password",
            ConnectionCreds::Mongo(_) => "mongo_password",
            ConnectionCreds::ClickHouse(_) => "clickhouse_password",
        }
    }
}

#[derive(Serialize, Deserialize, Clone, Copy, Default, PartialEq, Eq)]
pub enum ConnectionRole {
    #[default]
    #[serde(rename = "READER")]
    Reader,
    #[serde(rename = "WRITER")]
    Writer,
}

#[derive(Serialize, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct Connection {
    pub id: String,
    pub name: String,
    pub environment_id: String,
    #[serde(default)]
    pub ssh: SshConfig,
    pub local_port: u16,
    pub creds: ConnectionCreds,
    #[serde(default)]
    pub role: ConnectionRole,
}

#[derive(Serialize, Deserialize, Clone, Default)]
#[serde(rename_all = "camelCase")]
pub struct AppConfig {
    #[serde(default)]
    pub settings: AppSettings,
    #[serde(default)]
    pub environments: Vec<Environment>,
    #[serde(default)]
    pub connections: Vec<Connection>,
}

pub fn config_dir() -> PathBuf {
    dirs::home_dir()
        .expect("home directory not found")
        .join("Library/Application Support/db-connect")
}

pub fn config_path() -> PathBuf {
    config_dir().join("config.yaml")
}

pub fn load_config() -> Result<AppConfig, AppError> {
    let path = config_path();
    if !path.exists() {
        let cfg = AppConfig::default();
        save_config(&cfg)?;
        return Ok(cfg);
    }
    let raw = fs::read_to_string(&path).map_err(|e| AppError::Config(e.to_string()))?;
    serde_yaml::from_str(&raw).map_err(|e| AppError::Config(e.to_string()))
}

pub fn save_config(cfg: &AppConfig) -> Result<(), AppError> {
    let dir = config_dir();
    fs::create_dir_all(&dir).map_err(|e| AppError::Config(e.to_string()))?;
    let yaml = serde_yaml::to_string(cfg).map_err(|e| AppError::Config(e.to_string()))?;
    let tmp_path = dir.join("config.yaml.tmp");
    fs::write(&tmp_path, yaml).map_err(|e| AppError::Config(e.to_string()))?;
    fs::rename(&tmp_path, config_path()).map_err(|e| AppError::Config(e.to_string()))?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn round_trips_config() {
        let mut cfg = AppConfig::default();
        cfg.settings.ssh_username = "alice".into();
        cfg.environments.push(Environment {
            id: "env1".into(),
            name: "dev".into(),
            color: "#22c55e".into(),
            bastion_host: "bastion.dev.example.com".into(),
            bastion_port: None,
        });
        let yaml = serde_yaml::to_string(&cfg).unwrap();
        let parsed: AppConfig = serde_yaml::from_str(&yaml).unwrap();
        assert_eq!(parsed.settings.ssh_username, "alice");
        assert_eq!(parsed.environments[0].bastion_host, "bastion.dev.example.com");
    }

    #[test]
    fn round_trips_all_connection_types() {
        let mut cfg = AppConfig::default();
        cfg.connections.push(Connection {
            id: "conn-pg".into(),
            name: "prod-postgres".into(),
            environment_id: "env1".into(),
            ssh: SshConfig::default(),
            local_port: 5433,
            creds: ConnectionCreds::Postgres(PostgresCreds {
                remote_db_host: "db.internal.example.com".into(),
                remote_db_port: 5432,
                postgres_database: "mydb".into(),
                postgres_pool_size: 10,
                postgres_user: "alice".into(),
            }),
            role: ConnectionRole::default(),
        });
        cfg.connections.push(Connection {
            id: "conn-es".into(),
            name: "prod-elasticsearch".into(),
            environment_id: "env1".into(),
            ssh: SshConfig::default(),
            local_port: 9400,
            creds: ConnectionCreds::Elasticsearch(ElasticsearchCreds {
                remote_es_host: "es.internal.example.com".into(),
                remote_es_port: 9200,
                es_username: "elastic".into(),
            }),
            role: ConnectionRole::default(),
        });
        cfg.connections.push(Connection {
            id: "conn-mongo".into(),
            name: "prod-mongo".into(),
            environment_id: "env1".into(),
            ssh: SshConfig::default(),
            local_port: 27016,
            creds: ConnectionCreds::Mongo(MongoCreds {
                remote_mongo_host: "mongo.internal.example.com".into(),
                remote_mongo_port: 27017,
                mongo_database: "mydb".into(),
                mongo_username: "alice".into(),
            }),
            role: ConnectionRole::default(),
        });
        cfg.connections.push(Connection {
            id: "conn-ch-direct".into(),
            name: "prod-clickhouse-direct".into(),
            environment_id: "env1".into(),
            ssh: SshConfig::default(),
            local_port: 30008,
            creds: ConnectionCreds::ClickHouse(ClickHouseCreds {
                mode: ClickHouseConnectionMode::Direct,
                remote_ch_port: 8125,
                clickhouse_user: "default".into(),
                bastion: None,
            }),
            role: ConnectionRole::default(),
        });
        cfg.connections.push(Connection {
            id: "conn-ch-bastion".into(),
            name: "prod-clickhouse-bastion".into(),
            environment_id: "env1".into(),
            ssh: SshConfig::default(),
            local_port: 30009,
            creds: ConnectionCreds::ClickHouse(ClickHouseCreds {
                mode: ClickHouseConnectionMode::Bastion,
                remote_ch_port: 8125,
                clickhouse_user: "default".into(),
                bastion: Some(ClickHouseBastionConfig {
                    pem_file: "/Users/jdoe/.ssh/bastion.pem".into(),
                    bastion_ssh_user: "ubuntu".into(),
                    k8s_service: "rmn-clickhouse".into(),
                    k8s_service_port: 8123,
                }),
            }),
            role: ConnectionRole::default(),
        });

        let yaml = serde_yaml::to_string(&cfg).unwrap();
        let parsed: AppConfig = serde_yaml::from_str(&yaml).unwrap();

        match &parsed.connections[0].creds {
            ConnectionCreds::Postgres(c) => assert_eq!(c.remote_db_host, "db.internal.example.com"),
            _ => panic!("expected postgres creds"),
        }
        match &parsed.connections[1].creds {
            ConnectionCreds::Elasticsearch(c) => {
                assert_eq!(c.remote_es_host, "es.internal.example.com");
                assert_eq!(c.remote_es_port, 9200);
            }
            _ => panic!("expected elasticsearch creds"),
        }
        match &parsed.connections[2].creds {
            ConnectionCreds::Mongo(c) => {
                assert_eq!(c.remote_mongo_host, "mongo.internal.example.com");
                assert_eq!(c.remote_mongo_port, 27017);
                assert_eq!(c.mongo_database, "mydb");
            }
            _ => panic!("expected mongo creds"),
        }
        match &parsed.connections[3].creds {
            ConnectionCreds::ClickHouse(c) => {
                assert_eq!(c.mode, ClickHouseConnectionMode::Direct);
                assert_eq!(c.remote_ch_port, 8125);
                assert!(c.bastion.is_none());
            }
            _ => panic!("expected clickhouse creds"),
        }
        match &parsed.connections[4].creds {
            ConnectionCreds::ClickHouse(c) => {
                assert_eq!(c.mode, ClickHouseConnectionMode::Bastion);
                let bastion = c.bastion.as_ref().expect("bastion config");
                assert_eq!(bastion.k8s_service, "rmn-clickhouse");
                assert_eq!(bastion.k8s_service_port, 8123);
            }
            _ => panic!("expected clickhouse creds"),
        }
        assert_eq!(parsed.connections[0].creds.password_field(), "postgres_password");
        assert_eq!(parsed.connections[1].creds.password_field(), "elasticsearch_password");
        assert_eq!(parsed.connections[2].creds.password_field(), "mongo_password");
        assert_eq!(parsed.connections[3].creds.password_field(), "clickhouse_password");
        assert_eq!(parsed.connections[4].creds.password_field(), "clickhouse_password");
    }

    #[test]
    fn direct_mode_clickhouse_omits_bastion_field_in_yaml() {
        let creds = ConnectionCreds::ClickHouse(ClickHouseCreds {
            mode: ClickHouseConnectionMode::Direct,
            remote_ch_port: 8125,
            clickhouse_user: "default".into(),
            bastion: None,
        });
        let yaml = serde_yaml::to_string(&creds).unwrap();
        assert!(!yaml.contains("pemFile"));
        assert!(!yaml.contains("bastion:"));
    }
}
