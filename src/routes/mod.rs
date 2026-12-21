mod video;
mod tag;
mod scan;
mod export;
mod system;
mod location;
mod event;
mod shoebox;
mod settings;
mod day;
pub mod media;

use axum::Router;

use crate::services::AppState;

pub fn api_router(app_state: AppState) -> Router {
    Router::new()
        // Video routes
        .nest("/videos", video::router(app_state.clone()))
        // Tag routes
        .nest("/tags", tag::router(app_state.clone()))
        // Location routes
        .nest("/locations", location::router(app_state.clone()))
        // Event routes
        .nest("/events", event::router(app_state.clone()))
        // Shoebox routes
        .nest("/shoeboxes", shoebox::router(app_state.clone()))
        // Scan routes
        .nest("/scan", scan::router(app_state.clone()))
        // Export routes
        .nest("/export", export::router(app_state.clone()))
        // Settings routes
        .nest("/settings", settings::router(app_state.clone()))
        // Days routes
        .nest("/days", day::router(app_state.clone()))
        // System info routes
        .nest("/system", system::router(app_state))
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::{
        body::Body,
        http::{Method, Request, StatusCode},
    };
    use tower::ServiceExt;

    use crate::config::{
        Config, DatabaseConfig, MediaConfig, MediaSourcePathsConfig, ServerConfig,
    };

    fn test_app_state() -> AppState {
        let database_url = "postgres://fake:fake@127.0.0.1:5432/fake";
        let db = sqlx::postgres::PgPoolOptions::new()
            .connect_lazy(database_url)
            .expect("valid fake database URL");

        AppState {
            db,
            config: Config {
                server: ServerConfig {
                    host: "127.0.0.1".to_string(),
                    port: 0,
                },
                database: DatabaseConfig {
                    url: database_url.to_string(),
                    max_connections: 1,
                },
                media: MediaConfig {
                    media_source_paths_config: MediaSourcePathsConfig {
                        sources: None,
                        legacy_string: None,
                    },
                    source_paths: Vec::new(),
                    export_base_path: "./fake-exports".to_string(),
                    thumbnail_path: "./fake-thumbnails".to_string(),
                    max_concurrent_tasks: 1,
                },
            },
            scan_status: Default::default(),
        }
    }

    #[tokio::test]
    async fn people_routes_are_removed() {
        let response = api_router(test_app_state())
            .oneshot(
                Request::builder()
                    .method(Method::GET)
                    .uri("/people")
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();

        assert_eq!(response.status(), StatusCode::NOT_FOUND);
    }
}
