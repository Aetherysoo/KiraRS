use crate::error::{AppError, AppResult};
use crate::models::UpdateCheckResult;
use serde::Deserialize;
use std::path::PathBuf;
use std::process::Command;

#[cfg(windows)]
use std::os::windows::process::CommandExt;

#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x08000000;

pub const CURRENT_APP_VERSION: &str = env!("CARGO_PKG_VERSION");

fn update_err(message: impl Into<String>) -> AppError {
    AppError::Validation {
        code: "UPDATE_ERROR".into(),
        message: message.into(),
        field_errors: Default::default(),
    }
}

#[derive(Debug, Deserialize)]
struct GithubAsset {
    name: String,
    size: u64,
    browser_download_url: String,
    url: String,
}

#[derive(Debug, Deserialize)]
struct GithubRelease {
    tag_name: String,
    #[serde(default)]
    name: Option<String>,
    #[serde(default)]
    body: Option<String>,
    #[serde(default)]
    published_at: Option<String>,
    #[serde(default)]
    assets: Vec<GithubAsset>,
}

fn parse_semver(tag: &str) -> (u64, u64, u64) {
    let cleaned = tag.trim().trim_start_matches(['v', 'V']);
    let core = cleaned.split('-').next().unwrap_or(cleaned);
    let mut parts = core.split('.').map(|p| p.parse::<u64>().unwrap_or(0));
    let major = parts.next().unwrap_or(0);
    let minor = parts.next().unwrap_or(0);
    let patch = parts.next().unwrap_or(0);
    (major, minor, patch)
}

fn is_newer_version(current: &str, latest: &str) -> bool {
    parse_semver(latest) > parse_semver(current)
}

fn clean_repo(repo: &str) -> AppResult<String> {
    let trimmed = repo
        .trim()
        .trim_start_matches("https://github.com/")
        .trim_start_matches("http://github.com/")
        .trim_end_matches(".git")
        .trim_end_matches('/');
    let parts: Vec<&str> = trimmed.split('/').filter(|s| !s.is_empty()).collect();
    if parts.len() != 2 {
        return Err(update_err(
            "GitHub repository must be in the format owner/repo (e.g. Aetherysoo/KiraRS)",
        ));
    }
    Ok(format!("{}/{}", parts[0], parts[1]))
}

fn run_curl(args: &[String]) -> AppResult<Vec<u8>> {
    let mut cmd = Command::new("curl.exe");
    cmd.args(args);
    #[cfg(windows)]
    cmd.creation_flags(CREATE_NO_WINDOW);

    let output = cmd
        .output()
        .map_err(|e| update_err(format!("Failed to launch curl.exe: {}", e)))?;

    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();
        let stdout = String::from_utf8_lossy(&output.stdout).trim().to_string();
        let detail = if !stderr.is_empty() { stderr } else { stdout };
        return Err(update_err(format!("GitHub request failed: {}", detail)));
    }
    Ok(output.stdout)
}

pub fn check_github_update(repo: &str, token: Option<&str>) -> AppResult<UpdateCheckResult> {
    let slug = clean_repo(repo)?;
    let api_url = format!("https://api.github.com/repos/{}/releases/latest", slug);

    let mut args = vec![
        "-fsSL".into(),
        "-H".into(),
        "Accept: application/vnd.github+json".into(),
        "-H".into(),
        "User-Agent: KiraRS-Updater".into(),
    ];
    if let Some(tok) = token.map(|t| t.trim()).filter(|t| !t.is_empty()) {
        args.push("-H".into());
        args.push(format!("Authorization: Bearer {}", tok));
    }
    args.push(api_url);

    let body = run_curl(&args)?;
    let release: GithubRelease = serde_json::from_slice(&body)
        .map_err(|e| update_err(format!("Invalid response from GitHub Releases API: {}", e)))?;

    let asset = release
        .assets
        .iter()
        .find(|a| a.name.eq_ignore_ascii_case("KiraRS.exe"))
        .or_else(|| {
            release
                .assets
                .iter()
                .find(|a| a.name.eq_ignore_ascii_case("account.exe"))
        })
        .or_else(|| {
            release
                .assets
                .iter()
                .find(|a| a.name.to_ascii_lowercase().ends_with(".exe") && !a.name.to_ascii_lowercase().contains("portable"))
        });

    let latest_version = release.tag_name.trim().trim_start_matches(['v', 'V']).to_string();
    let update_available = is_newer_version(CURRENT_APP_VERSION, &release.tag_name);

    Ok(UpdateCheckResult {
        current_version: CURRENT_APP_VERSION.to_string(),
        latest_version,
        release_tag: release.tag_name,
        release_name: release.name.unwrap_or_default(),
        release_notes: release.body.unwrap_or_default(),
        published_at: release.published_at,
        update_available,
        asset_name: asset.map(|a| a.name.clone()),
        asset_size: asset.map(|a| a.size),
        asset_api_url: asset.map(|a| a.url.clone()),
        asset_browser_url: asset.map(|a| a.browser_download_url.clone()),
    })
}

pub fn install_github_update(
    asset_api_url: &str,
    asset_browser_url: Option<&str>,
    token: Option<&str>,
) -> AppResult<String> {
    let current_exe = std::env::current_exe().map_err(AppError::from)?;
    let exe_dir = current_exe
        .parent()
        .ok_or_else(|| update_err("Cannot determine application directory"))?
        .to_path_buf();

    let staged_exe = exe_dir.join("KiraRS.exe.new");
    let backup_exe = exe_dir.join("KiraRS.exe.bak");

    let has_token = token.map(|t| !t.trim().is_empty()).unwrap_or(false);
    let download_url = if has_token {
        asset_api_url.trim().to_string()
    } else {
        asset_browser_url
            .filter(|u| !u.trim().is_empty())
            .unwrap_or(asset_api_url)
            .trim()
            .to_string()
    };

    if !download_url.starts_with("https://") {
        return Err(update_err("Download URL must use HTTPS"));
    }

    let mut args = vec![
        "-fsSL".into(),
        "-H".into(),
        "User-Agent: KiraRS-Updater".into(),
    ];
    if let Some(tok) = token.map(|t| t.trim()).filter(|t| !t.is_empty()) {
        args.push("-H".into());
        args.push("Accept: application/octet-stream".into());
        args.push("-H".into());
        args.push(format!("Authorization: Bearer {}", tok));
    }
    args.push("-o".into());
    args.push(staged_exe.to_string_lossy().to_string());
    args.push(download_url);

    let _ = run_curl(&args)?;

    // Verify downloaded file is a real Windows PE executable ("MZ" header, >= 1 MB)
    let meta = std::fs::metadata(&staged_exe)?;
    if meta.len() < 1_000_000 {
        let _ = std::fs::remove_file(&staged_exe);
        return Err(update_err(format!(
            "Downloaded file is too small ({} bytes). Check your GitHub token permissions (Contents: Read).",
            meta.len()
        )));
    }
    let header = std::fs::read(&staged_exe)?;
    if header.len() < 2 || header[0] != b'M' || header[1] != b'Z' {
        let _ = std::fs::remove_file(&staged_exe);
        return Err(update_err("Downloaded file is not a valid Windows executable."));
    }

    // Write a tiny detached PowerShell updater script that waits for this process to exit,
    // swaps account.exe, and relaunches it with the same WebView2 environment.
    let pid = std::process::id();
    let script_path: PathBuf = std::env::temp_dir().join(format!("kirars_update_{}.ps1", pid));
    let webview_folder = std::env::var("WEBVIEW2_BROWSER_EXECUTABLE_FOLDER").unwrap_or_default();

    let ps_script = format!(
        r#"$ErrorActionPreference = 'SilentlyContinue'
$targetPid = {pid}
$exe = '{exe}'
$staged = '{staged}'
$bak = '{bak}'
$webview = '{webview}'
for ($i = 0; $i -lt 40; $i++) {{
    if (!(Get-Process -Id $targetPid -ErrorAction SilentlyContinue)) {{ break }}
    Start-Sleep -Milliseconds 250
}}
Start-Sleep -Milliseconds 300
if (Test-Path -LiteralPath $bak) {{ Remove-Item -LiteralPath $bak -Force }}
Move-Item -LiteralPath $exe -Destination $bak -Force
Move-Item -LiteralPath $staged -Destination $exe -Force
if ($webview) {{ $env:WEBVIEW2_BROWSER_EXECUTABLE_FOLDER = $webview }}
Start-Process -FilePath $exe -WorkingDirectory (Split-Path $exe)
Remove-Item -LiteralPath $MyInvocation.MyCommand.Path -Force
"#,
        pid = pid,
        exe = current_exe.to_string_lossy().replace('\'', "''"),
        staged = staged_exe.to_string_lossy().replace('\'', "''"),
        bak = backup_exe.to_string_lossy().replace('\'', "''"),
        webview = webview_folder.replace('\'', "''"),
    );

    std::fs::write(&script_path, ps_script)?;

    let mut launcher = Command::new("powershell.exe");
    launcher.args([
        "-NoProfile",
        "-ExecutionPolicy",
        "Bypass",
        "-WindowStyle",
        "Hidden",
        "-File",
        &script_path.to_string_lossy(),
    ]);
    #[cfg(windows)]
    launcher.creation_flags(CREATE_NO_WINDOW);
    launcher
        .spawn()
        .map_err(|e| update_err(format!("Failed to launch update helper: {}", e)))?;

    Ok("Update downloaded. Restarting application...".to_string())
}
