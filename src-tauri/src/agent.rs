use crate::domain::{
    AccountBalance, ActionIntent, BeloQuote, Currency, OperationKind, PaymentRail, PiggyBank,
};
use rust_decimal::Decimal;
use rust_decimal_macros::dec;
use uuid::Uuid;

/// Interprets everyday Spanish financial requests without exposing crypto jargon.
pub fn parse_spanish_intent(
    prompt: &str,
    balances: &[AccountBalance],
    piggy_banks: &[PiggyBank],
) -> Result<ActionIntent, String> {
    let trimmed = prompt.trim();
    if trimmed.is_empty() {
        return Err(
            "Escribe qué te gustaría hacer con tu plata (por ejemplo: «Pasá 80.000 pesos a dólares»)."
                .to_string(),
        );
    }

    let lower = trimmed.to_lowercase();
    let idem_key = format!("op-{}", &Uuid::new_v4().to_string()[..8]);

    // 1. Crypto on-chain transfer (mapped to PaymentRail::Crypto so Policy Engine can guard it)
    if lower.contains("cripto")
        || lower.contains("on-chain")
        || lower.contains("0x")
        || lower.contains("red ")
    {
        let amount = extract_number(&lower).unwrap_or(dec!(40.00));
        let recipient = extract_after_keyword(trimmed, &["a ", "para "])
            .unwrap_or_else(|| "0x71C...9A4".to_string());
        return Ok(ActionIntent {
            idempotency_key: idem_key,
            kind: OperationKind::TransferCrypto,
            rail: PaymentRail::Crypto,
            source_currency: Currency::Usdc,
            target_currency: Currency::Usdc,
            source_amount: amount,
            recipient_label: recipient,
            piggy_bank_id: None,
            original_prompt: trimmed.to_string(),
        });
    }

    // 2. Pix payment / withdrawal in Brazil
    if lower.contains("pix") || lower.contains("reales") || lower.contains("brl") || lower.contains("brasil") {
        let amount = extract_number(&lower).unwrap_or(dec!(120.00));
        let src_cur = if lower.contains("dólar") || lower.contains("dolar") || lower.contains("usd") {
            Currency::Usdc
        } else {
            Currency::Brl
        };
        let recipient = extract_after_keyword(trimmed, &["a ", "para "])
            .unwrap_or_else(|| "Café Paulista (cafe.paulista@pix.br)".to_string());
        return Ok(ActionIntent {
            idempotency_key: idem_key,
            kind: OperationKind::WithdrawPix,
            rail: PaymentRail::Pix,
            source_currency: src_cur,
            target_currency: Currency::Brl,
            source_amount: amount,
            recipient_label: recipient,
            piggy_bank_id: None,
            original_prompt: trimmed.to_string(),
        });
    }

    // 3. Piggy bank / savings deposit
    if lower.contains("alcanc")
        || lower.contains("ahorr")
        || lower.contains("separ")
        || lower.contains("apart")
        || lower.contains("guardar")
    {
        let piggy = piggy_banks
            .iter()
            .find(|p| lower.contains(&p.name.to_lowercase()))
            .or_else(|| piggy_banks.first());
        let pb_id = piggy.map(|p| p.id.clone());
        let pb_name = piggy
            .map(|p| p.name.clone())
            .unwrap_or_else(|| "Fondo de tranquilidad".to_string());

        if let Some(pct) = extract_percent(&lower) {
            let ars_balance = balances
                .iter()
                .find(|b| b.currency == Currency::Ars)
                .map(|b| b.amount)
                .unwrap_or(Decimal::ZERO);
            let source_amount = ars_balance
                .checked_mul(pct)
                .and_then(|v| v.checked_div(dec!(100)))
                .ok_or_else(|| "No pudimos calcular el monto porcentual de ahorro.".to_string())?
                .round_dp(2);
            return Ok(ActionIntent {
                idempotency_key: idem_key,
                kind: OperationKind::FundPiggyBank,
                rail: PaymentRail::PiggyBank,
                source_currency: Currency::Ars,
                target_currency: Currency::Usdc,
                source_amount,
                recipient_label: pb_name,
                piggy_bank_id: pb_id,
                original_prompt: trimmed.to_string(),
            });
        }

        let amount = extract_number(&lower).unwrap_or(dec!(50.00));
        let src_cur = if lower.contains("peso") || lower.contains("ars") || amount >= dec!(1000) {
            Currency::Ars
        } else {
            Currency::Usdc
        };
        return Ok(ActionIntent {
            idempotency_key: idem_key,
            kind: OperationKind::FundPiggyBank,
            rail: PaymentRail::PiggyBank,
            source_currency: src_cur,
            target_currency: Currency::Usdc,
            source_amount: amount,
            recipient_label: pb_name,
            piggy_bank_id: pb_id,
            original_prompt: trimmed.to_string(),
        });
    }

    // 4. Send / transfer to @belotag or CVU/alias
    if lower.contains("envi")
        || lower.contains("mand")
        || lower.contains("transfer")
        || lower.contains("pag")
        || lower.contains("@")
        || lower.contains("cvu")
        || lower.contains("cbu")
        || lower.contains("alias")
    {
        let is_cvu = lower.contains("cvu") || lower.contains("cbu") || lower.contains("alias");
        let amount = extract_number(&lower).unwrap_or(dec!(25.00));
        let src_cur = if lower.contains("peso") || lower.contains("ars") {
            Currency::Ars
        } else if lower.contains("real") || lower.contains("brl") {
            Currency::Brl
        } else {
            Currency::Usdc
        };

        let recipient = extract_handle(trimmed)
            .or_else(|| extract_after_keyword(trimmed, &["a ", "para "]))
            .unwrap_or_else(|| {
                if is_cvu {
                    "alquiler.depto.belo".to_string()
                } else {
                    "@sofia".to_string()
                }
            });

        return Ok(ActionIntent {
            idempotency_key: idem_key,
            kind: if is_cvu {
                OperationKind::TransferCvu
            } else {
                OperationKind::TransferBelotag
            },
            rail: if is_cvu {
                PaymentRail::CvuAlias
            } else {
                PaymentRail::Belotag
            },
            source_currency: src_cur,
            target_currency: src_cur,
            source_amount: amount,
            recipient_label: recipient,
            piggy_bank_id: None,
            original_prompt: trimmed.to_string(),
        });
    }

    // 5. Currency conversion (pesos <-> dólares digitales)
    let amount = extract_number(&lower).unwrap_or(dec!(80000.00));
    let to_pesos = lower.contains("a pesos") || lower.contains("a ars");
    let (src_cur, dst_cur) = if to_pesos {
        (Currency::Usdc, Currency::Ars)
    } else if lower.contains("a real") || lower.contains("a brl") {
        (Currency::Usdc, Currency::Brl)
    } else {
        (Currency::Ars, Currency::Usdc)
    };

    Ok(ActionIntent {
        idempotency_key: idem_key,
        kind: OperationKind::ConvertCurrency,
        rail: PaymentRail::InternalSwap,
        source_currency: src_cur,
        target_currency: dst_cur,
        source_amount: amount,
        recipient_label: format!("Cuenta {}", dst_cur.simple_name()),
        piggy_bank_id: None,
        original_prompt: trimmed.to_string(),
    })
}

pub fn build_plain_spanish_explanation(
    intent: &ActionIntent,
    quote: &BeloQuote,
    blocked_reason: Option<&str>,
) -> (String, String) {
    let title = match intent.kind {
        OperationKind::ConvertCurrency => format!(
            "Pasar {} {} a {}",
            quote.source_amount.round_dp(2),
            quote.source_currency.code(),
            quote.target_currency.simple_name()
        ),
        OperationKind::FundPiggyBank => {
            format!("Guardar en alcancía «{}»", intent.recipient_label)
        }
        OperationKind::TransferBelotag => {
            format!("Enviar {} {} a {}", quote.source_amount.round_dp(2), quote.source_currency.code(), intent.recipient_label)
        }
        OperationKind::TransferCvu => {
            format!("Transferir a alias/CVU {}", intent.recipient_label)
        }
        OperationKind::WithdrawPix => {
            format!("Pagar {} BRL por Pix a {}", quote.target_amount.round_dp(2), intent.recipient_label)
        }
        OperationKind::TransferCrypto => {
            format!("Envío por red cripto a {}", intent.recipient_label)
        }
        OperationKind::SimulateSalaryDeposit => {
            "Ahorro automático tras ingreso".to_string()
        }
    };

    if let Some(reason) = blocked_reason {
        let explanation = format!(
            "Frenamos esta operación antes de cotizarla en Belo porque {}",
            lowercase_first(reason)
        );
        return (title, explanation);
    }

    let fee_text = if quote.fee_percent == Decimal::ZERO {
        "sin comisión (0%)".to_string()
    } else {
        format!(
            "con una comisión clara de {} {} ({}%)",
            quote.fee_amount_source.round_dp(2),
            quote.source_currency.code(),
            quote.fee_percent.round_dp(2)
        )
    };

    let explanation = match intent.kind {
        OperationKind::ConvertCurrency => format!(
            "Cambias {} {} a {} {} ({}), {}. Tu plata queda protegida dentro de tu cuenta y recién se ejecuta cuando confirmes el código de Belo.",
            quote.source_amount.round_dp(2),
            quote.source_currency.code(),
            quote.target_amount.round_dp(2),
            quote.target_currency.code(),
            quote.rate_label,
            fee_text
        ),
        OperationKind::FundPiggyBank => format!(
            "Apartamos {} {} y los guardamos como {} {} en tu alcancía «{}», {}. Allí empiezan a rendir ~4.8% anual hasta que decidas usarlos.",
            quote.source_amount.round_dp(2),
            quote.source_currency.code(),
            quote.target_amount.round_dp(2),
            quote.target_currency.code(),
            intent.recipient_label,
            fee_text
        ),
        OperationKind::WithdrawPix => format!(
            "Se debitan {} {} ({}) para acreditar {} reales vía Pix a «{}». Cumple tus límites y espera tu código por correo.",
            quote.source_amount.round_dp(2),
            quote.source_currency.code(),
            fee_text,
            quote.target_amount.round_dp(2),
            intent.recipient_label
        ),
        _ => format!(
            "Enviamos {} {} a «{}» {}, dentro de tu tope por operación y diario. Nada se mueve sin tu aprobación en Belo.",
            quote.source_amount.round_dp(2),
            quote.source_currency.code(),
            intent.recipient_label,
            fee_text
        ),
    };

    (title, explanation)
}

fn lowercase_first(s: &str) -> String {
    let mut chars = s.chars();
    match chars.next() {
        None => String::new(),
        Some(f) => f.to_lowercase().collect::<String>() + chars.as_str(),
    }
}

fn extract_percent(lower: &str) -> Option<Decimal> {
    for token in lower.split_whitespace() {
        if let Some(stripped) = token.strip_suffix('%') {
            if let Ok(val) = stripped.replace(',', ".").parse::<Decimal>() {
                if val > Decimal::ZERO && val <= dec!(100) {
                    return Some(val);
                }
            }
        }
    }
    None
}

fn extract_number(lower: &str) -> Option<Decimal> {
    for raw in lower.split_whitespace() {
        let cleaned = raw
            .trim_matches(|c: char| !c.is_ascii_digit() && c != '.' && c != ',');
        if cleaned.is_empty() || raw.ends_with('%') {
            continue;
        }
        // Handle LatAm thousands separators like "80.000" or "250.000"
        let normalized = if cleaned.contains('.') && !cleaned.contains(',') {
            let parts: Vec<&str> = cleaned.split('.').collect();
            if parts.len() >= 2 && parts.last().map(|p| p.len() == 3).unwrap_or(false) {
                cleaned.replace('.', "")
            } else {
                cleaned.to_string()
            }
        } else if cleaned.contains(',') && !cleaned.contains('.') {
            let parts: Vec<&str> = cleaned.split(',').collect();
            if parts.len() >= 2 && parts.last().map(|p| p.len() == 3).unwrap_or(false) {
                cleaned.replace(',', "")
            } else {
                cleaned.replace(',', ".")
            }
        } else {
            cleaned.replace(',', "")
        };

        if let Ok(val) = normalized.parse::<Decimal>() {
            if val > Decimal::ZERO && val <= dec!(1_000_000_000) {
                return Some(val);
            }
        }
    }
    None
}

fn extract_handle(text: &str) -> Option<String> {
    for token in text.split_whitespace() {
        if token.starts_with('@') && token.len() > 1 {
            return Some(token.trim_end_matches([',', '.', ';']).to_string());
        }
    }
    None
}

/// Case-insensitive suffix extraction anchored strictly to valid UTF-8 char boundaries of `text`.
/// Avoids panics when Unicode case folding (e.g. `İ` -> `i\u{307}`) changes byte lengths.
fn extract_after_keyword(text: &str, keys: &[&str]) -> Option<String> {
    let mut best: Option<(usize, &str)> = None;
    for (byte_idx, _) in text.char_indices() {
        let slice_lower = text[byte_idx..].to_lowercase();
        for &key in keys {
            if slice_lower.starts_with(key) {
                best = Some((byte_idx, key));
            }
        }
    }

    let (start_idx, matched_key) = best?;
    let key_char_count = matched_key.chars().count();
    let after_key = text[start_idx..]
        .char_indices()
        .nth(key_char_count)
        .map(|(offset, _)| &text[start_idx + offset..])
        .unwrap_or("");
    let candidate = after_key.trim().trim_end_matches('.');
    if !candidate.is_empty() && candidate.chars().count() <= 48 {
        Some(candidate.to_string())
    } else {
        None
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn handles_unicode_uppercase_without_utf8_slice_panic() {
        // U+0130 ('İ') expands byte length when lowercased ("i\u{307}")
        let res = extract_after_keyword("Enviar a İSTANBUL", &["a ", "para "]);
        assert_eq!(res.as_deref(), Some("İSTANBUL"));

        let res_es = extract_after_keyword("Enviá 25 dólares a ÍÑIGO", &["a ", "para "]);
        assert_eq!(res_es.as_deref(), Some("ÍÑIGO"));
    }

    #[test]
    fn parses_latam_formatted_pesos_and_ignores_extreme_numbers() {
        let balances = vec![AccountBalance {
            currency: Currency::Ars,
            simple_label: "Pesos".to_string(),
            helper_text: "Ok".to_string(),
            amount: dec!(485000.00),
            usd_equivalent: dec!(411.02),
        }];
        let intent = parse_spanish_intent("Pasá 80.000 pesos a dólares", &balances, &[])
            .expect("should parse valid Spanish prompt");
        assert_eq!(intent.source_amount, dec!(80000));
        assert_eq!(intent.source_currency, Currency::Ars);
        assert_eq!(intent.target_currency, Currency::Usdc);

        // Extreme number beyond operational cap is ignored safely without overflow
        let huge = extract_number("enviar 999999999999999999999999999 dolares");
        assert!(huge.is_none());
    }
}
