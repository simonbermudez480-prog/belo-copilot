use crate::domain::{
    AccountBalance, ActionIntent, BeloQuote, Contact, PolicyCheckItem, PolicyVerdict, RuleSet,
};
use rust_decimal::Decimal;
use std::collections::HashSet;

#[derive(Debug, Clone)]
pub struct PolicyEvaluation {
    pub verdict: PolicyVerdict,
    pub checks: Vec<PolicyCheckItem>,
    pub blocked_reason: Option<String>,
}

/// Deterministic zero-bypass policy engine.
/// AI/LLM input only suggests an `ActionIntent`; Rust enforces every single rule here.
pub fn evaluate_policy(
    intent: &ActionIntent,
    quote: &BeloQuote,
    rules: &RuleSet,
    balances: &[AccountBalance],
    contacts: &[Contact],
    executed_idempotency_keys: &HashSet<String>,
) -> PolicyEvaluation {
    let mut checks = Vec::with_capacity(11);
    let mut first_block: Option<String> = None;

    let mut record = |code: &str, label: &str, passed: bool, detail: String| {
        if !passed && first_block.is_none() {
            first_block = Some(detail.clone());
        }
        checks.push(PolicyCheckItem {
            code: code.to_string(),
            label: label.to_string(),
            passed,
            detail,
        });
    };

    // 1. PANIC_FREEZE
    let not_frozen = !rules.panic_frozen;
    record(
        "PANIC_FREEZE",
        "Agente activo (sin bloqueo de pánico)",
        not_frozen,
        if not_frozen {
            "El escudo permite preparar propuestas.".to_string()
        } else {
            "Activaste el botón de pánico: el agente tiene congelado todo movimiento de plata.".to_string()
        },
    );

    // 2. POSITIVE_AMOUNT
    let positive_amount = intent.source_amount > Decimal::ZERO && quote.target_amount > Decimal::ZERO;
    record(
        "POSITIVE_AMOUNT",
        "Monto válido mayor a cero",
        positive_amount,
        if positive_amount {
            format!(
                "Monto exacto validado: {} {}",
                intent.source_amount.normalize(),
                intent.source_currency.code()
            )
        } else {
            "El monto debe ser mayor a cero para operar.".to_string()
        },
    );

    // 3. IDEMPOTENCY
    let not_duplicate = !executed_idempotency_keys.contains(&intent.idempotency_key);
    record(
        "IDEMPOTENCY",
        "Protección anti-duplicados (idempotencia)",
        not_duplicate,
        if not_duplicate {
            format!("Clave única verificada ({}).", intent.idempotency_key)
        } else {
            "Esta operación ya fue ejecutada anteriormente; se bloquea para evitar doble cobro.".to_string()
        },
    );

    // 4. SUFFICIENT_BALANCE (checked arithmetic prevents overflow panics)
    let available = balances
        .iter()
        .find(|b| b.currency == intent.source_currency)
        .map(|b| b.amount)
        .unwrap_or(Decimal::ZERO);
    let total_needed_opt = intent.source_amount.checked_add(quote.fee_amount_source);
    let has_balance = total_needed_opt.map(|n| available >= n).unwrap_or(false);
    record(
        "SUFFICIENT_BALANCE",
        "Saldo disponible suficiente",
        has_balance,
        match total_needed_opt {
            Some(total_needed) if has_balance => format!(
                "Disponible: {} {} (requerido con comisión: {} {}).",
                available.round_dp(2),
                intent.source_currency.code(),
                total_needed.round_dp(2),
                intent.source_currency.code()
            ),
            Some(total_needed) => format!(
                "Saldo insuficiente en {}: tienes {} y necesitas {} (incluyendo comisión).",
                intent.source_currency.simple_name(),
                available.round_dp(2),
                total_needed.round_dp(2)
            ),
            None => "El monto más la comisión excede el límite numérico seguro.".to_string(),
        },
    );

    // 5. ALLOWED_CURRENCY
    let source_ok = rules.allowed_currencies.contains(&intent.source_currency);
    let target_ok = rules.allowed_currencies.contains(&intent.target_currency);
    let currencies_ok = source_ok && target_ok;
    record(
        "ALLOWED_CURRENCY",
        "Monedas autorizadas en tus reglas",
        currencies_ok,
        if currencies_ok {
            format!(
                "{} -> {} habilitado.",
                intent.source_currency.code(),
                intent.target_currency.code()
            )
        } else {
            format!(
                "La moneda {} o {} no está habilitada en tus reglas actuales (puedes activarla en Apartado Pro).",
                intent.source_currency.code(),
                intent.target_currency.code()
            )
        },
    );

    // 6. ALLOWED_RAIL
    let rail_ok = rules.allowed_rails.contains(&intent.rail);
    record(
        "ALLOWED_RAIL",
        "Medio / riel de pago permitido",
        rail_ok,
        if rail_ok {
            format!("Riel autorizado: {}.", intent.rail.label())
        } else {
            format!(
                "El medio «{}» está desactivado por seguridad para evitar errores. Puedes habilitarlo en Apartado Pro.",
                intent.rail.label()
            )
        },
    );

    // 7. TRUSTED_CONTACT
    let trusted_ok = if !intent.rail.is_external() || !rules.trusted_contacts_only {
        true
    } else {
        let needle = intent.recipient_label.to_lowercase();
        contacts.iter().any(|c| {
            c.trusted
                && (needle.contains(&c.handle.to_lowercase())
                    || needle.contains(&c.name.to_lowercase()))
        })
    };
    record(
        "TRUSTED_CONTACT",
        "Verificación de destinatario de confianza",
        trusted_ok,
        if trusted_ok {
            if rules.trusted_contacts_only && intent.rail.is_external() {
                format!("Destinatario verificado en tu agenda segura ({}).", intent.recipient_label)
            } else {
                "Destinatario permitido por tu configuración.".to_string()
            }
        } else {
            format!(
                "«{}» no figura en tus contactos de confianza y activaste la regla de solo contactos seguros.",
                intent.recipient_label
            )
        },
    );

    // 8. PER_TX_LIMIT
    let within_tx_limit = quote.usd_equivalent <= rules.per_tx_limit_usd;
    record(
        "PER_TX_LIMIT",
        "Dentro del tope por operación",
        within_tx_limit,
        if within_tx_limit {
            format!(
                "Equivale a USD {} (tu máximo por operación es USD {}).",
                quote.usd_equivalent.round_dp(2),
                rules.per_tx_limit_usd.round_dp(2)
            )
        } else {
            format!(
                "La operación equivale a USD {} y supera tu límite por operación de USD {}.",
                quote.usd_equivalent.round_dp(2),
                rules.per_tx_limit_usd.round_dp(2)
            )
        },
    );

    // 9. DAILY_LIMIT (checked arithmetic prevents overflow panics)
    let projected_daily_opt = rules.daily_spent_usd.checked_add(quote.usd_equivalent);
    let within_daily_limit = projected_daily_opt
        .map(|projected| projected <= rules.daily_limit_usd)
        .unwrap_or(false);
    record(
        "DAILY_LIMIT",
        "Dentro del presupuesto diario",
        within_daily_limit,
        match projected_daily_opt {
            Some(projected_daily) if within_daily_limit => format!(
                "Acumulado hoy con esta operación: USD {} de USD {}.",
                projected_daily.round_dp(2),
                rules.daily_limit_usd.round_dp(2)
            ),
            Some(projected_daily) => format!(
                "Con esta operación llevarías USD {} hoy, superando tu tope diario de USD {}.",
                projected_daily.round_dp(2),
                rules.daily_limit_usd.round_dp(2)
            ),
            None => "El acumulado diario excede el límite numérico seguro.".to_string(),
        },
    );

    // 10. FEE_CEILING
    let fee_ok = quote.fee_percent <= rules.max_fee_percent;
    record(
        "FEE_CEILING",
        "Comisión transparente dentro de lo permitido",
        fee_ok,
        if fee_ok {
            format!(
                "Comisión de {}% (tu techo permitido es {}%).",
                quote.fee_percent.round_dp(2),
                rules.max_fee_percent.round_dp(2)
            )
        } else {
            format!(
                "La comisión ({}%) supera el máximo permitido ({}%).",
                quote.fee_percent.round_dp(2),
                rules.max_fee_percent.round_dp(2)
            )
        },
    );

    // 11. HUMAN_APPROVAL_GATE (Non-bypassable architectural invariant)
    record(
        "HUMAN_APPROVAL_GATE",
        "Control humano obligatorio (código Belo)",
        true,
        if rules.always_require_approval {
            "Siempre requiere tu confirmación explícita con el enlace y código de Belo antes de mover plata.".to_string()
        } else {
            "Protección de Belo activa: toda transferencia o conversión exige confirmación humana.".to_string()
        },
    );

    let verdict = if first_block.is_some() {
        PolicyVerdict::Blocked
    } else {
        PolicyVerdict::NeedsHumanApproval
    };

    PolicyEvaluation {
        verdict,
        checks,
        blocked_reason: first_block,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::domain::{Currency, OperationKind, PaymentRail};
    use chrono::Duration;
    use chrono::Utc;
    use rust_decimal_macros::dec;

    fn sample_balances() -> Vec<AccountBalance> {
        vec![
            AccountBalance {
                currency: Currency::Ars,
                simple_label: "Pesos argentinos".to_string(),
                helper_text: "Disponible".to_string(),
                amount: dec!(485000.00),
                usd_equivalent: dec!(411.02),
            },
            AccountBalance {
                currency: Currency::Usdc,
                simple_label: "Dólares digitales".to_string(),
                helper_text: "Disponible".to_string(),
                amount: dec!(1240.50),
                usd_equivalent: dec!(1240.50),
            },
            AccountBalance {
                currency: Currency::Brl,
                simple_label: "Reales para Pix".to_string(),
                helper_text: "Disponible".to_string(),
                amount: dec!(620.00),
                usd_equivalent: dec!(107.83),
            },
        ]
    }

    fn sample_contacts() -> Vec<Contact> {
        vec![Contact {
            id: "c1".to_string(),
            name: "Sofía Méndez".to_string(),
            handle: "@sofia".to_string(),
            rail: PaymentRail::Belotag,
            trusted: true,
        }]
    }

    fn sample_intent(
        rail: PaymentRail,
        src: Currency,
        dst: Currency,
        amount: Decimal,
        recipient: &str,
        idem: &str,
    ) -> ActionIntent {
        ActionIntent {
            idempotency_key: idem.to_string(),
            kind: OperationKind::TransferBelotag,
            rail,
            source_currency: src,
            target_currency: dst,
            source_amount: amount,
            recipient_label: recipient.to_string(),
            piggy_bank_id: None,
            original_prompt: "test".to_string(),
        }
    }

    fn sample_quote(
        src: Currency,
        dst: Currency,
        src_amt: Decimal,
        dst_amt: Decimal,
        usd_eq: Decimal,
        fee_pct: Decimal,
    ) -> BeloQuote {
        BeloQuote {
            quote_id: "q-test-1".to_string(),
            source_currency: src,
            target_currency: dst,
            source_amount: src_amt,
            target_amount: dst_amt,
            usd_equivalent: usd_eq,
            exchange_rate_display: dec!(1.0),
            rate_label: "1:1".to_string(),
            fee_amount_source: (src_amt * fee_pct / dec!(100)).round_dp(2),
            fee_percent: fee_pct,
            approval_url: "https://app.belo.app/approve/q-test-1".to_string(),
            expires_at: Utc::now() + Duration::minutes(15),
            demo_otp_code: "482910".to_string(),
        }
    }

    #[test]
    fn valid_transfer_requires_human_approval() {
        let rules = RuleSet::default();
        let intent = sample_intent(
            PaymentRail::Belotag,
            Currency::Usdc,
            Currency::Usdc,
            dec!(25.00),
            "@sofia",
            "idem-1",
        );
        let quote = sample_quote(
            Currency::Usdc,
            Currency::Usdc,
            dec!(25.00),
            dec!(25.00),
            dec!(25.00),
            dec!(0.00),
        );
        let res = evaluate_policy(
            &intent,
            &quote,
            &rules,
            &sample_balances(),
            &sample_contacts(),
            &HashSet::new(),
        );
        assert_eq!(res.verdict, PolicyVerdict::NeedsHumanApproval);
        assert!(res.blocked_reason.is_none());
        assert_eq!(res.checks.len(), 11);
        assert!(res.checks.iter().all(|c| c.passed));
    }

    #[test]
    fn blocks_when_panic_frozen() {
        let rules = RuleSet {
            panic_frozen: true,
            ..Default::default()
        };
        let intent = sample_intent(
            PaymentRail::Belotag,
            Currency::Usdc,
            Currency::Usdc,
            dec!(10.00),
            "@sofia",
            "idem-2",
        );
        let quote = sample_quote(
            Currency::Usdc,
            Currency::Usdc,
            dec!(10.00),
            dec!(10.00),
            dec!(10.00),
            dec!(0.00),
        );
        let res = evaluate_policy(
            &intent,
            &quote,
            &rules,
            &sample_balances(),
            &sample_contacts(),
            &HashSet::new(),
        );
        assert_eq!(res.verdict, PolicyVerdict::Blocked);
        assert!(res.checks.iter().any(|c| c.code == "PANIC_FREEZE" && !c.passed));
    }

    #[test]
    fn blocks_over_per_tx_limit() {
        let rules = RuleSet::default(); // per_tx_limit = 150.00
        let intent = sample_intent(
            PaymentRail::Belotag,
            Currency::Usdc,
            Currency::Usdc,
            dec!(500.00),
            "@sofia",
            "idem-3",
        );
        let quote = sample_quote(
            Currency::Usdc,
            Currency::Usdc,
            dec!(500.00),
            dec!(500.00),
            dec!(500.00),
            dec!(0.00),
        );
        let res = evaluate_policy(
            &intent,
            &quote,
            &rules,
            &sample_balances(),
            &sample_contacts(),
            &HashSet::new(),
        );
        assert_eq!(res.verdict, PolicyVerdict::Blocked);
        assert!(res.checks.iter().any(|c| c.code == "PER_TX_LIMIT" && !c.passed));
    }

    #[test]
    fn blocks_over_cumulative_daily_limit() {
        let rules = RuleSet {
            daily_spent_usd: dec!(220.00),
            ..Default::default()
        }; // daily = 300.00
        let intent = sample_intent(
            PaymentRail::Belotag,
            Currency::Usdc,
            Currency::Usdc,
            dec!(100.00),
            "@sofia",
            "idem-4",
        );
        let quote = sample_quote(
            Currency::Usdc,
            Currency::Usdc,
            dec!(100.00),
            dec!(100.00),
            dec!(100.00),
            dec!(0.00),
        );
        let res = evaluate_policy(
            &intent,
            &quote,
            &rules,
            &sample_balances(),
            &sample_contacts(),
            &HashSet::new(),
        );
        assert_eq!(res.verdict, PolicyVerdict::Blocked);
        assert!(res.checks.iter().any(|c| c.code == "DAILY_LIMIT" && !c.passed));
    }

    #[test]
    fn blocks_disabled_crypto_rail_by_default() {
        let rules = RuleSet::default();
        let intent = sample_intent(
            PaymentRail::Crypto,
            Currency::Usdc,
            Currency::Usdc,
            dec!(40.00),
            "0xabc123",
            "idem-5",
        );
        let quote = sample_quote(
            Currency::Usdc,
            Currency::Usdc,
            dec!(40.00),
            dec!(40.00),
            dec!(40.00),
            dec!(0.40),
        );
        let res = evaluate_policy(
            &intent,
            &quote,
            &rules,
            &sample_balances(),
            &sample_contacts(),
            &HashSet::new(),
        );
        assert_eq!(res.verdict, PolicyVerdict::Blocked);
        assert!(res.checks.iter().any(|c| c.code == "ALLOWED_RAIL" && !c.passed));
    }

    #[test]
    fn blocks_untrusted_contact_when_rule_enabled() {
        let rules = RuleSet {
            trusted_contacts_only: true,
            ..Default::default()
        };
        let intent = sample_intent(
            PaymentRail::Belotag,
            Currency::Usdc,
            Currency::Usdc,
            dec!(20.00),
            "@desconocido",
            "idem-6",
        );
        let quote = sample_quote(
            Currency::Usdc,
            Currency::Usdc,
            dec!(20.00),
            dec!(20.00),
            dec!(20.00),
            dec!(0.00),
        );
        let res = evaluate_policy(
            &intent,
            &quote,
            &rules,
            &sample_balances(),
            &sample_contacts(),
            &HashSet::new(),
        );
        assert_eq!(res.verdict, PolicyVerdict::Blocked);
        assert!(res.checks.iter().any(|c| c.code == "TRUSTED_CONTACT" && !c.passed));
    }

    #[test]
    fn blocks_duplicate_idempotency_key() {
        let rules = RuleSet::default();
        let intent = sample_intent(
            PaymentRail::Belotag,
            Currency::Usdc,
            Currency::Usdc,
            dec!(20.00),
            "@sofia",
            "idem-dup",
        );
        let quote = sample_quote(
            Currency::Usdc,
            Currency::Usdc,
            dec!(20.00),
            dec!(20.00),
            dec!(20.00),
            dec!(0.00),
        );
        let mut executed = HashSet::new();
        executed.insert("idem-dup".to_string());
        let res = evaluate_policy(
            &intent,
            &quote,
            &rules,
            &sample_balances(),
            &sample_contacts(),
            &executed,
        );
        assert_eq!(res.verdict, PolicyVerdict::Blocked);
        assert!(res.checks.iter().any(|c| c.code == "IDEMPOTENCY" && !c.passed));
    }

    #[test]
    fn blocks_insufficient_balance_including_fee_with_decimal_exactness() {
        let rules = RuleSet::default();
        // Exact boundary: balance is 620.00 BRL, requesting 619.00 + 0.50% fee (3.10) = 622.10 > 620.00
        let intent = sample_intent(
            PaymentRail::Pix,
            Currency::Brl,
            Currency::Brl,
            dec!(619.00),
            "Café Paulista",
            "idem-8",
        );
        let quote = sample_quote(
            Currency::Brl,
            Currency::Brl,
            dec!(619.00),
            dec!(619.00),
            dec!(107.65),
            dec!(0.50),
        );
        let res = evaluate_policy(
            &intent,
            &quote,
            &rules,
            &sample_balances(),
            &sample_contacts(),
            &HashSet::new(),
        );
        assert_eq!(res.verdict, PolicyVerdict::Blocked);
        assert!(res.checks.iter().any(|c| c.code == "SUFFICIENT_BALANCE" && !c.passed));
    }

    #[test]
    fn extreme_decimal_overflow_blocks_cleanly_without_panicking() {
        let rules = RuleSet {
            daily_spent_usd: Decimal::MAX - dec!(1.0),
            ..Default::default()
        };
        let intent = sample_intent(
            PaymentRail::Belotag,
            Currency::Usdc,
            Currency::Usdc,
            Decimal::MAX,
            "@sofia",
            "idem-overflow",
        );
        let quote = sample_quote(
            Currency::Usdc,
            Currency::Usdc,
            Decimal::MAX,
            Decimal::MAX,
            dec!(100.00),
            dec!(0.00),
        );
        let res = evaluate_policy(
            &intent,
            &quote,
            &rules,
            &sample_balances(),
            &sample_contacts(),
            &HashSet::new(),
        );
        assert_eq!(res.verdict, PolicyVerdict::Blocked);
        assert!(res.checks.iter().any(|c| c.code == "DAILY_LIMIT" && !c.passed));
    }
}
