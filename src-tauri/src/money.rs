use crate::error::{AppError, AppResult};
use rust_decimal::prelude::ToPrimitive;
use rust_decimal::Decimal;
use std::str::FromStr;

/// Parse a decimal string (e.g. "1234.56", "-0.50", "100", "") into exact signed sen (i64).
/// Rejects values with more than 2 fractional digits unless trailing zeros.
pub fn parse_sen(input: &str) -> AppResult<i64> {
    let trimmed = input.trim().replace(',', "");
    if trimmed.is_empty() {
        return Ok(0);
    }
    let dec = Decimal::from_str(&trimmed).map_err(|_| {
        AppError::validation(
            "INVALID_AMOUNT",
            format!("Invalid monetary amount: '{}'", input),
        )
    })?;
    let normalized = dec.normalize();
    if normalized.scale() > 2 {
        return Err(AppError::validation(
            "INVALID_PRECISION",
            format!("Amount '{}' exceeds 2 decimal places", input),
        ));
    }
    let scaled = dec
        .checked_mul(Decimal::from(100))
        .ok_or_else(|| AppError::validation("AMOUNT_OVERFLOW", "Monetary amount overflow"))?;
    scaled
        .trunc()
        .to_i64()
        .ok_or_else(|| AppError::validation("AMOUNT_OVERFLOW", "Monetary amount out of range"))
}

/// Format exact signed sen (i64) as a 2-decimal string (e.g. 105 -> "1.05", -50 -> "-0.50").
pub fn format_sen(sen: i64) -> String {
    let sign = if sen < 0 { "-" } else { "" };
    let abs = sen.unsigned_abs();
    let ringgit = abs / 100;
    let cents = abs % 100;
    format!("{}{}.{:02}", sign, ringgit, cents)
}

pub fn checked_add(a: i64, b: i64) -> AppResult<i64> {
    a.checked_add(b)
        .ok_or_else(|| AppError::validation("AMOUNT_OVERFLOW", "Monetary addition overflow"))
}

pub fn checked_sub(a: i64, b: i64) -> AppResult<i64> {
    a.checked_sub(b)
        .ok_or_else(|| AppError::validation("AMOUNT_OVERFLOW", "Monetary subtraction overflow"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_and_formats_exact_sen() {
        assert_eq!(parse_sen("0").unwrap(), 0);
        assert_eq!(parse_sen("1234.56").unwrap(), 123456);
        assert_eq!(parse_sen("-0.50").unwrap(), -50);
        assert_eq!(parse_sen("1,000.00").unwrap(), 100000);
        assert_eq!(format_sen(123456), "1234.56");
        assert_eq!(format_sen(-50), "-0.50");
        assert_eq!(format_sen(0), "0.00");
        assert!(parse_sen("1.234").is_err());
    }
}
