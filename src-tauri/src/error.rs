use serde::Serialize;
use serde_json::Value;
use std::fmt;

/// Structured error returned from all Tauri IPC commands.
#[derive(Debug, Clone, Serialize)]
pub struct ApiError {
    pub code: &'static str,
    pub message: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub details: Option<Value>,
}

impl ApiError {
    pub fn validation(message: impl Into<String>) -> Self {
        Self {
            code: "VALIDATION_ERROR",
            message: message.into(),
            details: None,
        }
    }

    pub fn validation_with_details(message: impl Into<String>, details: Value) -> Self {
        Self {
            code: "VALIDATION_ERROR",
            message: message.into(),
            details: Some(details),
        }
    }

    pub fn not_found(message: impl Into<String>) -> Self {
        Self {
            code: "NOT_FOUND",
            message: message.into(),
            details: None,
        }
    }

    pub fn conflict(message: impl Into<String>) -> Self {
        Self {
            code: "CONFLICT",
            message: message.into(),
            details: None,
        }
    }

    pub fn insufficient_balance(message: impl Into<String>, details: Option<Value>) -> Self {
        Self {
            code: "INSUFFICIENT_BALANCE",
            message: message.into(),
            details,
        }
    }

    pub fn archived_student(message: impl Into<String>) -> Self {
        Self {
            code: "ARCHIVED_STUDENT",
            message: message.into(),
            details: None,
        }
    }

    pub fn already_reversed(message: impl Into<String>) -> Self {
        Self {
            code: "ALREADY_REVERSED",
            message: message.into(),
            details: None,
        }
    }

    pub fn reason_in_use(message: impl Into<String>) -> Self {
        Self {
            code: "REASON_IN_USE",
            message: message.into(),
            details: None,
        }
    }

    pub fn invalid_json(message: impl Into<String>) -> Self {
        Self {
            code: "INVALID_JSON",
            message: message.into(),
            details: None,
        }
    }

    pub fn db(message: impl Into<String>) -> Self {
        Self {
            code: "DB_ERROR",
            message: message.into(),
            details: None,
        }
    }

    pub fn internal(message: impl Into<String>) -> Self {
        Self {
            code: "INTERNAL_ERROR",
            message: message.into(),
            details: None,
        }
    }
}

impl fmt::Display for ApiError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "[{}] {}", self.code, self.message)
    }
}

impl std::error::Error for ApiError {}

impl From<sqlx::Error> for ApiError {
    fn from(err: sqlx::Error) -> Self {
        ApiError::db(err.to_string())
    }
}

impl From<serde_json::Error> for ApiError {
    fn from(err: serde_json::Error) -> Self {
        ApiError::invalid_json(format!("invalid JSON: {err}"))
    }
}
