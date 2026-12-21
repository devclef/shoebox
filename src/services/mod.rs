// Removed when the /api/days route calls get_days in the next step.
#[allow(dead_code)]
pub mod day;
mod scanner;
pub mod settings;
mod thumbnail;
mod video;
mod tag;
mod person;
mod export;
mod location;
mod event;
mod shoebox;

pub use scanner::*;
pub use thumbnail::*;
pub use video::*;
pub use tag::*;
pub use person::*;
pub use export::*;
pub use location::*;
pub use event::*;
pub use shoebox::*;

use sqlx::{Pool, Postgres};
use crate::config::Config;
use std::sync::Arc;
use tokio::sync::RwLock;

/// Represents the current status of a scan operation
#[derive(Clone, Debug)]
#[derive(Default)]
pub struct ScanStatus {
    pub in_progress: bool,
    pub new_videos_count: usize,
    pub updated_videos_count: usize,
    pub missing_count: usize,
}


#[derive(Clone)]
pub struct AppState {
    pub db: Pool<Postgres>,
    pub config: Config,
    pub scan_status: Arc<RwLock<ScanStatus>>,
}
