use serde::Serialize;
use std::collections::HashMap;
use thiserror::Error;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct IpcError {
    pub code: String,
    pub message: String,
    pub field_errors: HashMap<String, String>,
}

#[derive(Debug, Error)]
pub enum AppError {
    #[error("{message}")]
    Validation {
        code: String,
        message: String,
        field_errors: HashMap<String, String>,
    },
    #[error("Not found: {0}")]
    NotFound(String),
    #[error("Conflict: {0}")]
    Conflict(String),
    #[error("Database error: {0}")]
    Db(#[from] rusqlite::Error),
    #[error("IO error: {0}")]
    Io(#[from] std::io::Error),
    #[error("CSV error: {0}")]
    Csv(#[from] csv::Error),
    #[error("Internal error: {0}")]
    Internal(String),
}

impl AppError {
    pub fn validation(code: impl Into<String>, message: impl Into<String>) -> Self {
        Self::Validation {
            code: code.into(),
            message: message.into(),
            field_errors: HashMap::new(),
        }
    }

    pub fn field_error(
        code: impl Into<String>,
        message: impl Into<String>,
        field: impl Into<String>,
        detail: impl Into<String>,
    ) -> Self {
        let mut field_errors = HashMap::new();
        field_errors.insert(field.into(), detail.into());
        Self::Validation {
            code: code.into(),
            message: message.into(),
            field_errors,
        }
    }

    pub fn to_ipc(&self) -> IpcError {
        match self {
            AppError::Validation {
                code,
                message,
                field_errors,
            } => IpcError {
                code: code.clone(),
                message: message.clone(),
                field_errors: field_errors.clone(),
            },
            AppError::NotFound(m) => IpcError {
                code: "NOT_FOUND".into(),
                message: m.clone(),
                field_errors: HashMap::new(),
            },
            AppError::Conflict(m) => IpcError {
                code: "CONFLICT".into(),
                message: m.clone(),
                field_errors: HashMap::new(),
            },
            AppError::Db(e) => IpcError {
                code: "DB_ERROR".into(),
                message: e.to_string(),
                field_errors: HashMap::new(),
            },
            AppError::Io(e) => IpcError {
                code: "IO_ERROR".into(),
                message: e.to_string(),
                field_errors: HashMap::new(),
            },
            AppError::Csv(e) => IpcError {
                code: "CSV_ERROR".into(),
                message: e.to_string(),
                field_errors: HashMap::new(),
            },
            AppError::Internal(m) => IpcError {
                code: "INTERNAL_ERROR".into(),
                message: m.clone(),
                field_errors: HashMap::new(),
            },
        }
    }
}

impl Serialize for AppError {
    fn serialize<S>(&self, serializer: S) -> Result<S::Ok, S::Error>
    where
        S: serde::Serializer,
    {
        self.to_ipc().serialize(serializer)
    }
}

pub type AppResult<T> = Result<T, AppError>;
