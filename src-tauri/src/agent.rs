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

    let normalized_spoken = normalize_spoken_spanish(trimmed);
    let lower = normalized_spoken.to_lowercase();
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
            .or_else(|| extract_known_contact_alias(&lower))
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

pub(crate) fn extract_percent_from_text(text: &str) -> Option<Decimal> {
    let normalized = normalize_spoken_spanish(text).to_lowercase();
    extract_percent(&normalized)
}

pub(crate) fn extract_number_from_text(text: &str) -> Option<Decimal> {
    let normalized = normalize_spoken_spanish(text).to_lowercase();
    extract_number(&normalized)
}

/// Normalizes spoken LatAm Spanish number words (e.g. "ochenta mil", "veinte por ciento",
/// "uno punto cinco") and handles ("arroba sofía") into canonical tokens for deterministic parsing.
pub(crate) fn normalize_spoken_spanish(input: &str) -> String {
    let raw_tokens: Vec<&str> = input.split_whitespace().collect();
    if raw_tokens.is_empty() {
        return String::new();
    }

    let mut out: Vec<String> = Vec::with_capacity(raw_tokens.len());
    let mut i = 0;

    while i < raw_tokens.len() {
        let tok = raw_tokens[i];
        let clean = strip_edge_punct(tok).to_lowercase();

        // Normalize "arroba <handle>" -> "@<handle>"
        if clean == "arroba" && i + 1 < raw_tokens.len() {
            let next_clean = strip_edge_punct(raw_tokens[i + 1]);
            if !next_clean.is_empty() {
                out.push(format!("@{}", fold_basic_accents(&next_clean.to_lowercase())));
                i += 2;
                continue;
            }
        }

        // Handle "un mil" / "una mil" / "un por ciento"
        if (clean == "un" || clean == "una") && i + 1 < raw_tokens.len() {
            let next_clean = strip_edge_punct(raw_tokens[i + 1]).to_lowercase();
            if next_clean == "mil" {
                let (val, consumed) = parse_spanish_number_run(&raw_tokens[i + 1..], Some(1));
                let mut rendered = val.to_string();
                let mut step = 1 + consumed;
                let (pct_suffix, extra) =
                    try_consume_decimal_or_pct(&raw_tokens[i + step..], &mut rendered);
                if pct_suffix {
                    rendered.push('%');
                }
                step += extra;
                out.push(rendered);
                i += step;
                continue;
            }
            if is_por_ciento_pair(&raw_tokens[i + 1..]) {
                out.push("1%".to_string());
                i += 3;
                continue;
            }
        }

        // Numeric token like "80" or "1.5" possibly followed by "mil" or "por ciento" or "punto/coma <n>"
        if let Ok(int_val) = clean.parse::<u64>() {
            let mut value_str = int_val.to_string();
            let mut step = 1;

            if i + step < raw_tokens.len() {
                let after = strip_edge_punct(raw_tokens[i + step]).to_lowercase();
                if after == "mil" && int_val < 1_000_000 {
                    if let Some(scaled) = int_val.checked_mul(1000) {
                        value_str = scaled.to_string();
                        step += 1;
                    }
                } else if (after == "millón" || after == "millon" || after == "millones")
                    && int_val <= 100
                {
                    if let Some(scaled) = int_val.checked_mul(1_000_000) {
                        value_str = scaled.to_string();
                        step += 1;
                    }
                }
            }

            let (has_pct, extra) = try_consume_decimal_or_pct(&raw_tokens[i + step..], &mut value_str);
            if has_pct {
                value_str.push('%');
            }
            step += extra;
            out.push(value_str);
            i += step;
            continue;
        }

        // Alphabetic Spanish number words
        if spoken_number_word_value(&clean).is_some() || clean == "mil" {
            let (val, consumed) = parse_spanish_number_run(&raw_tokens[i..], None);
            if consumed > 0 && val > 0 {
                let mut rendered = val.to_string();
                let mut step = consumed;
                let (has_pct, extra) = try_consume_decimal_or_pct(&raw_tokens[i + step..], &mut rendered);
                if has_pct {
                    rendered.push('%');
                }
                step += extra;
                out.push(rendered);
                i += step;
                continue;
            }
        }

        // Existing numeric formatting like "80.000" followed by "por ciento"
        if !clean.is_empty()
            && clean.chars().all(|c| c.is_ascii_digit() || c == '.' || c == ',')
            && is_por_ciento_pair(&raw_tokens[i + 1..])
        {
            out.push(format!("{}%", clean));
            i += 3;
            continue;
        }

        out.push(tok.to_string());
        i += 1;
    }

    out.join(" ")
}

fn strip_edge_punct(s: &str) -> &str {
    s.trim_matches(|c: char| matches!(c, ',' | '.' | ';' | ':' | '!' | '?' | '¿' | '¡' | '"' | '«' | '»' | '(' | ')'))
}

fn fold_basic_accents(s: &str) -> String {
    s.chars()
        .map(|c| match c {
            'á' => 'a',
            'é' => 'e',
            'í' => 'i',
            'ó' => 'o',
            'ú' | 'ü' => 'u',
            _ => c,
        })
        .collect()
}

fn is_por_ciento_pair(rest: &[&str]) -> bool {
    if rest.len() < 2 {
        return false;
    }
    strip_edge_punct(rest[0]).eq_ignore_ascii_case("por")
        && strip_edge_punct(rest[1]).eq_ignore_ascii_case("ciento")
}

fn try_consume_decimal_or_pct(rest: &[&str], value_str: &mut String) -> (bool, usize) {
    let mut extra = 0;
    if rest.len() >= 2 {
        let sep = strip_edge_punct(rest[0]).to_lowercase();
        if sep == "punto" || sep == "coma" {
            let frac_raw = strip_edge_punct(rest[1]).to_lowercase();
            let frac_val = frac_raw
                .parse::<u64>()
                .ok()
                .or_else(|| spoken_number_word_value(&frac_raw));
            if let Some(frac) = frac_val {
                if frac <= 99 {
                    value_str.push('.');
                    value_str.push_str(&frac.to_string());
                    extra += 2;
                }
            }
        }
    }
    if is_por_ciento_pair(&rest[extra..]) {
        extra += 2;
        return (true, extra);
    }
    (false, extra)
}

fn parse_spanish_number_run(tokens: &[&str], initial_group: Option<u64>) -> (u64, usize) {
    let mut total: u64 = 0;
    let mut group: u64 = initial_group.unwrap_or(0);
    let mut idx = 0;
    let mut matched = initial_group.is_some();

    while idx < tokens.len() {
        let w = strip_edge_punct(tokens[idx]).to_lowercase();
        if w == "mil" {
            let scale = if group == 0 { 1 } else { group };
            if let Some(scaled) = scale.checked_mul(1000).and_then(|v| total.checked_add(v)) {
                total = scaled;
                group = 0;
                matched = true;
                idx += 1;
                continue;
            }
            break;
        }
        if (w == "millón" || w == "millon" || w == "millones") && group > 0 && group <= 100 {
            if let Some(scaled) = group.checked_mul(1_000_000).and_then(|v| total.checked_add(v)) {
                total = scaled;
                group = 0;
                matched = true;
                idx += 1;
                continue;
            }
            break;
        }
        if w == "y" && matched && idx + 1 < tokens.len() {
            let next_w = strip_edge_punct(tokens[idx + 1]).to_lowercase();
            if spoken_number_word_value(&next_w).is_some() {
                idx += 1;
                continue;
            }
        }
        if let Some(val) = spoken_number_word_value(&w) {
            if let Some(next_group) = group.checked_add(val) {
                group = next_group;
                matched = true;
                idx += 1;
                continue;
            }
        }
        break;
    }

    (total.saturating_add(group), idx)
}

fn spoken_number_word_value(w: &str) -> Option<u64> {
    match w {
        "uno" => Some(1),
        "dos" => Some(2),
        "tres" => Some(3),
        "cuatro" => Some(4),
        "cinco" => Some(5),
        "seis" => Some(6),
        "siete" => Some(7),
        "ocho" => Some(8),
        "nueve" => Some(9),
        "diez" => Some(10),
        "once" => Some(11),
        "doce" => Some(12),
        "trece" => Some(13),
        "catorce" => Some(14),
        "quince" => Some(15),
        "dieciseis" | "dieciséis" => Some(16),
        "diecisiete" => Some(17),
        "dieciocho" => Some(18),
        "diecinueve" => Some(19),
        "veinte" => Some(20),
        "veintiuno" | "veintiun" | "veintiún" => Some(21),
        "veintidos" | "veintidós" => Some(22),
        "veintitres" | "veintitrés" => Some(23),
        "veinticuatro" => Some(24),
        "veinticinco" => Some(25),
        "veintiseis" | "veintiséis" => Some(26),
        "veintisiete" => Some(27),
        "veintiocho" => Some(28),
        "veintinueve" => Some(29),
        "treinta" => Some(30),
        "cuarenta" => Some(40),
        "cincuenta" => Some(50),
        "sesenta" => Some(60),
        "setenta" => Some(70),
        "ochenta" => Some(80),
        "noventa" => Some(90),
        "cien" | "ciento" => Some(100),
        "doscientos" | "doscientas" => Some(200),
        "trescientos" | "trescientas" => Some(300),
        "cuatrocientos" | "cuatrocientas" => Some(400),
        "quinientos" | "quinientas" => Some(500),
        "seiscientos" | "seiscientas" => Some(600),
        "setecientos" | "setecientas" => Some(700),
        "ochocientos" | "ochocientas" => Some(800),
        "novecientos" | "novecientas" => Some(900),
        _ => None,
    }
}

fn extract_known_contact_alias(lower: &str) -> Option<String> {
    let folded = fold_basic_accents(lower);
    if folded.contains("sofia") {
        return Some("@sofia".to_string());
    }
    if folded.contains("paulista") {
        return Some("Café Paulista (cafe.paulista@pix.br)".to_string());
    }
    if folded.contains("alquiler") || folded.contains("propietario") {
        return Some("alquiler.depto.belo".to_string());
    }
    None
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
    let tokens: Vec<&str> = text.split_whitespace().collect();
    for (i, token) in tokens.iter().enumerate() {
        if token.starts_with('@') && token.len() > 1 {
            return Some(token.trim_end_matches([',', '.', ';', '!', '?']).to_string());
        }
        if strip_edge_punct(token).eq_ignore_ascii_case("arroba") {
            if let Some(next) = tokens.get(i + 1) {
                let clean = strip_edge_punct(next);
                if !clean.is_empty() {
                    return Some(format!("@{}", fold_basic_accents(&clean.to_lowercase())));
                }
            }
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

    #[test]
    fn parses_spoken_spanish_numbers_percentages_and_handles() {
        let balances = vec![AccountBalance {
            currency: Currency::Ars,
            simple_label: "Pesos".to_string(),
            helper_text: "Ok".to_string(),
            amount: dec!(485000.00),
            usd_equivalent: dec!(411.02),
        }];

        let swap = parse_spanish_intent("Pasá ochenta mil pesos a dólares.", &balances, &[])
            .expect("should parse spoken eighty thousand");
        assert_eq!(swap.source_amount, dec!(80000));
        assert_eq!(swap.source_currency, Currency::Ars);
        assert_eq!(swap.target_currency, Currency::Usdc);

        let transfer = parse_spanish_intent(
            "Enviá veinticinco dólares a arroba Sofía.",
            &balances,
            &[],
        )
        .expect("should parse spoken transfer and handle");
        assert_eq!(transfer.source_amount, dec!(25));
        assert_eq!(transfer.recipient_label, "@sofia");

        let pct = parse_spanish_intent(
            "Separá veinte por ciento de mis pesos a mi alcancía.",
            &balances,
            &[],
        )
        .expect("should parse spoken percentage");
        assert_eq!(pct.source_amount, dec!(97000.00));

        let pix = parse_spanish_intent("Pagá ciento veinte reales por Pix.", &balances, &[])
            .expect("should parse compound hundred-twenty");
        assert_eq!(pix.source_amount, dec!(120));
        assert_eq!(pix.rail, PaymentRail::Pix);
    }
}
