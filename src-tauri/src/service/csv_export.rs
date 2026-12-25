use crate::error::AppResult;
use crate::models::{CsvExportRequest, CsvExportResult};
use std::fs::File;
use std::io::Write;
use std::path::Path;

/// Write UTF-8 with BOM CSV file using RFC 4180 escaping so Excel opens Malaysian currency/text cleanly.
pub fn export_csv(req: &CsvExportRequest) -> AppResult<CsvExportResult> {
    let path = Path::new(&req.file_path);
    if let Some(parent) = path.parent() {
        if !parent.as_os_str().is_empty() {
            std::fs::create_dir_all(parent)?;
        }
    }
    let mut file = File::create(path)?;
    // UTF-8 BOM
    file.write_all(&[0xEF, 0xBB, 0xBF])?;

    let mut wtr = csv::Writer::from_writer(file);
    wtr.write_record(&req.headers)?;
    for row in &req.rows {
        wtr.write_record(row)?;
    }
    wtr.flush()?;

    Ok(CsvExportResult {
        file_path: req.file_path.clone(),
        rows_written: req.rows.len(),
    })
}
