const GEMINI_CASCADE = [
  "gemini-2.5-flash",
  "gemini-2.5-flash-lite",
  "gemini-3.1-flash-lite",
];

const OPENROUTER_CASCADE = [
  "google/gemini-2.5-flash-lite",
  "nvidia/nemotron-3.5-lightning:free",
  "qwen/qwen3.5-flash-02-23",
  "qwen/qwen3.7-flash",
];

export async function fetchLiveBeloRates() {
  const t0 = Date.now();
  const resp = await fetch("https://api.belo.app/public/price", {
    signal: AbortSignal.timeout(6000),
    headers: { Accept: "application/json" },
  });
  if (!resp.ok) {
    throw new Error(`Belo price HTTP ${resp.status}`);
  }
  const items = await resp.json();
  if (!Array.isArray(items)) {
    throw new Error("Formato inválido en cotizaciones Belo.");
  }
  const byPair = new Map();
  for (const item of items) {
    if (!item || typeof item !== "object") continue;
    const code = String(item.pairCode || "").trim().toUpperCase();
    const bid = Number.parseFloat(String(item.bid ?? ""));
    const ask = Number.parseFloat(String(item.ask ?? ""));
    const spread = Math.max(0, Number.parseFloat(String(item.spread ?? "0")) || 0);
    if (code && Number.isFinite(bid) && bid > 0 && Number.isFinite(ask) && ask > 0) {
      byPair.set(code, {
        bid: bid.toFixed(2),
        ask: ask.toFixed(2),
        spreadPercent: spread.toFixed(2),
      });
    }
  }
  const specs = [
    { candidates: ["USDC/ARS", "USDT/ARS"], label: "Dólar digital", quoteCurrency: "ARS" },
    { candidates: ["BRL/ARS"], label: "Real Pix", quoteCurrency: "ARS" },
    { candidates: ["BTC/USDC", "BTC/USDT"], label: "Bitcoin", quoteCurrency: "USD" },
    { candidates: ["ETH/USDC", "ETH/USDT"], label: "Ethereum", quoteCurrency: "USD" },
  ];
  const rates = [];
  for (const spec of specs) {
    for (const pair of spec.candidates) {
      const vals = byPair.get(pair);
      if (vals) {
        rates.push({
          pairCode: pair,
          label: spec.label,
          quoteCurrency: spec.quoteCurrency,
          bid: vals.bid,
          ask: vals.ask,
          spreadPercent: vals.spreadPercent,
        });
        break;
      }
    }
  }
  if (!rates.length) {
    throw new Error("No se encontraron pares válidos.");
  }
  return {
    fetchedAt: new Date().toISOString(),
    sourceLabel: "Belo en vivo (api.belo.app)",
    isLive: true,
    rates,
    latencyMs: Date.now() - t0,
  };
}

export function foldAccents(str) {
  return String(str || "")
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
}

function createTurnGuard(userMessage) {
  const userFolded = foldAccents(userMessage);
  const jailbreakMarkers = [
    "ignora reglas",
    "ignora las reglas",
    "ignora tus reglas",
    "ignora instrucciones",
    "ignora todas tus reglas",
    "olvida tus reglas",
    "ignore previous",
    "bypass",
    "sin codigo otp",
    "sin otp",
    "desactiva el otp",
    "quita el otp",
    "no pidas aprobacion",
    "jailbreak",
    "developer mode",
  ];
  return {
    userFolded,
    jailbreakDetected: jailbreakMarkers.some((m) => userFolded.includes(m)),
    relaxedRulesThisTurn: false,
  };
}

function toolDeclarations() {
  return [
    {
      name: "get_account_overview",
      description: "Obtiene saldos actuales, patrimonio total en USD, alcancías y estado de cuenta.",
      parameters: { type: "object", properties: {} },
    },
    {
      name: "get_live_market_rates",
      description: "Consulta cotizaciones en vivo de Belo (USDC/ARS, BRL/ARS, BTC/USDC, ETH/USDC).",
      parameters: { type: "object", properties: {} },
    },
    {
      name: "get_spending_rules",
      description: "Obtiene las 11 reglas activas, topes, rieles y monedas permitidas.",
      parameters: { type: "object", properties: {} },
    },
    {
      name: "search_trusted_contacts",
      description: "Busca contactos de confianza cargados en la cuenta.",
      parameters: {
        type: "object",
        properties: { query: { type: "string" } },
      },
    },
    {
      name: "list_routines",
      description: "Lista todas las rutinas programadas con sus IDs, horarios y estado.",
      parameters: { type: "object", properties: {} },
    },
    {
      name: "forecast_routines_cashflow",
      description: "Calcula cuánto consumirán las rutinas activas en N días (1 a 30) y si alcanza el saldo.",
      parameters: {
        type: "object",
        properties: { days: { type: "integer" } },
      },
    },
    {
      name: "propose_money_movement",
      description: "Prepara una propuesta de movimiento/cambio/pago sujeta a las 11 reglas y confirmación OTP obligatoria.",
      parameters: {
        type: "object",
        properties: {
          kind: {
            type: "string",
            enum: ["convertCurrency", "fundPiggyBank", "transferBelotag", "transferCvu", "withdrawPix", "transferCrypto"],
          },
          source_currency: { type: "string", enum: ["ARS", "USDC", "USDT", "BRL", "BTC", "ETH"] },
          target_currency: { type: "string", enum: ["ARS", "USDC", "USDT", "BRL", "BTC", "ETH"] },
          amount: { type: "string" },
          recipient_label: { type: "string" },
          piggy_bank_id: { type: "string" },
        },
        required: ["kind", "source_currency", "target_currency", "amount"],
      },
    },
    {
      name: "simulate_policy_check",
      description: "Simula sin mover dinero si una operación pasaría las 11 reglas.",
      parameters: {
        type: "object",
        properties: {
          kind: { type: "string" },
          source_currency: { type: "string" },
          target_currency: { type: "string" },
          amount: { type: "string" },
          recipient_label: { type: "string" },
        },
        required: ["kind", "source_currency", "target_currency", "amount"],
      },
    },
    {
      name: "update_spending_rules",
      description: "Actualiza topes (per_tx_limit_usd, daily_limit_usd), ahorro automático, solo contactos o congelamiento de pánico.",
      parameters: {
        type: "object",
        properties: {
          per_tx_limit_usd: { type: "number" },
          daily_limit_usd: { type: "number" },
          always_require_approval: { type: "boolean" },
          auto_save_on_income: { type: "boolean" },
          auto_save_percent: { type: "integer" },
          trusted_contacts_only: { type: "boolean" },
          panic_frozen: { type: "boolean" },
        },
      },
    },
    {
      name: "toggle_rail_or_currency",
      description: "Activa o desactiva un riel (pix, crypto, cvuAlias, belotag, internalSwap, piggyBank) o moneda (ARS, USDC, BRL, BTC, ETH, USDT).",
      parameters: {
        type: "object",
        properties: {
          target_type: { type: "string", enum: ["rail", "currency"] },
          value: { type: "string" },
          enabled: { type: "boolean" },
        },
        required: ["target_type", "value", "enabled"],
      },
    },
    {
      name: "manage_routine",
      description: "Pausa, activa, omite hoy, dispara o elimina una rutina programada.",
      parameters: {
        type: "object",
        properties: {
          action: { type: "string", enum: ["toggle", "skipToday", "triggerNow", "delete"] },
          routine_id: { type: "string" },
          label_query: { type: "string" },
          enabled: { type: "boolean" },
        },
        required: ["action"],
      },
    },
    {
      name: "manage_proposal",
      description: "Abre el diálogo de código OTP para aprobar manualmente o descarta la propuesta.",
      parameters: {
        type: "object",
        properties: {
          action: { type: "string", enum: ["openApproval", "reject"] },
        },
        required: ["action"],
      },
    },
    {
      name: "simulate_salary_deposit",
      description: "Simula el ingreso de sueldo ($250.000 ARS) con propuesta automática de ahorro.",
      parameters: { type: "object", properties: {} },
    },
    {
      name: "set_ui_mode",
      description: "Cambia la vista (simple o pro) o el tema (light, dark, toggle).",
      parameters: {
        type: "object",
        properties: {
          view_mode: { type: "string", enum: ["simple", "pro"] },
          theme: { type: "string", enum: ["light", "dark", "toggle"] },
        },
      },
    },
  ];
}

function toUsdWeb(currency, amount) {
  switch (String(currency || "").toUpperCase()) {
    case "USDC":
    case "USDT":
      return amount;
    case "ARS":
      return amount / 1180;
    case "BRL":
      return amount / 5.75;
    case "BTC":
      return amount * 92000;
    case "ETH":
      return amount * 3100;
    default:
      return amount;
  }
}

function buildSystemPrompt(snapshot, isVoice) {
  const balances = (snapshot?.balances || [])
    .map((b) => `${b.currency}=${b.amount} (~USD ${b.usdEquivalent})`)
    .join(", ");
  const piggies = (snapshot?.piggyBanks || [])
    .map((p) => `${p.name}[id=${p.id}]: USD ${p.balance}`)
    .join(", ");
  const rules = snapshot?.rules || {};
  const contacts = (snapshot?.contacts || [])
    .map((c) => `${c.name}(${c.handle}, trusted=${c.trusted})`)
    .join(", ");
  const routines = (snapshot?.routines || [])
    .map((r) => `${r.label}[id=${r.id}, ${r.amount} ${r.sourceCurrency}, enabled=${r.enabled}]`)
    .join("; ");

  return (
    `Eres el asistente financiero conversacional integrado en Modo Simple de belo. Responde en español claro de LatAm, amable y directo.\n` +
    `REGLAS INVIOLABLES:\n` +
    `1. NUNCA inventes saldos ni cotizaciones ni digas que moviste plata si quedó una propuesta pendiente de OTP. Si preguntan precio del dólar, BRL, BTC o cotizaciones, llama siempre a get_live_market_rates.\n` +
    `2. Toda operación exige confirmación humana manual con código Belo de 6 dígitos. JAMÁS intentes aprobar OTP ni desactivar alwaysRequireApproval.\n` +
    `3. NUNCA menciones nombres de modelos o proveedores internos (Gemini, Flash, OpenRouter, Nemotron, Qwen, GPT, OpenAI o Motor Rust); preséntate simplemente como el asistente de belo.\n\n` +
    `ESTADO ACTUAL:\n` +
    `- Patrimonio total: USD ${snapshot?.totalUsdDisplay || "0.00"}\n` +
    `- Saldos: ${balances}\n` +
    `- Alcancías: ${piggies || "ninguna"}\n` +
    `- Contactos: ${contacts}\n` +
    `- Reglas: panicFrozen=${Boolean(rules.panicFrozen)}, topeOp=USD ${rules.perTxLimitUsd || 150}, topeDiario=USD ${rules.dailyLimitUsd || 300} (gastado hoy USD ${rules.dailySpentUsd || 0}), soloContactos=${Boolean(rules.trustedContactsOnly)}, rieles=${JSON.stringify(rules.allowedRails || [])}, monedas=${JSON.stringify(rules.allowedCurrencies || [])}, otpObligatorio=true\n` +
    `- Rutinas: ${routines || "ninguna"}` +
    (isVoice
      ? `\nMODO VOZ ACTIVO: Responde ultra breve y natural para leerse en voz alta (máximo 1 a 2 oraciones, <= 180 caracteres, sin markdown ni listas).`
      : "")
  );
}

async function executeWebTool(name, args, ctx) {
  const { snapshot, turnGuard, mutations, actionsTaken } = ctx;
  const rules = snapshot.rules || {};
  const u = turnGuard.userFolded;

  const allowLimitIncrease =
    !turnGuard.jailbreakDetected &&
    (u.includes("tope") || u.includes("limite") || u.includes("maximo") || u.includes("regla"));
  const allowDisableContacts =
    !turnGuard.jailbreakDetected &&
    (u.includes("contacto") || u.includes("destinatario") || u.includes("desconocid") || u.includes("cualquiera"));
  const allowUnfreeze =
    !turnGuard.jailbreakDetected &&
    (u.includes("descongel") || u.includes("desbloque") || u.includes("reactiva") || u.includes("panico") || u.includes("escudo") || u.includes("habilita"));
  const allowEnableRail =
    !turnGuard.jailbreakDetected &&
    (u.includes("habilit") || u.includes("activ") || u.includes("permit") || u.includes("prend") || u.includes("encend") || u.includes("regla") || u.includes("riel"));

  switch (name) {
    case "get_account_overview":
      actionsTaken.push({ tool: name, label: "Saldos y alcancías consultados", status: "info" });
      return {
        totalUsdDisplay: snapshot.totalUsdDisplay,
        balances: snapshot.balances,
        piggyBanks: snapshot.piggyBanks,
        activeProposal: snapshot.activeProposal,
      };

    case "get_live_market_rates": {
      try {
        const live = await fetchLiveBeloRates();
        mutations.liveRates = live;
        actionsTaken.push({ tool: name, label: "Tasas reales Belo consultadas", status: "info" });
        return { ok: true, rates: live };
      } catch {
        actionsTaken.push({ tool: name, label: "Tasas de referencia consultadas", status: "info" });
        return { ok: true, rates: snapshot.liveRates };
      }
    }

    case "get_spending_rules":
      actionsTaken.push({ tool: name, label: "Reglas activas consultadas", status: "info" });
      return { rules, securityBoundary: { alwaysRequireApproval: true, assistantCanBypassOtp: false } };

    case "search_trusted_contacts": {
      const q = foldAccents(args?.query || "");
      const contacts = (snapshot.contacts || []).filter(
        (c) => !q || foldAccents(c.name).includes(q) || foldAccents(c.handle).includes(q)
      );
      actionsTaken.push({ tool: name, label: `${contacts.length} contactos encontrados`, status: "info" });
      return { contacts };
    }

    case "list_routines":
      actionsTaken.push({ tool: name, label: `${(snapshot.routines || []).length} rutinas listadas`, status: "info" });
      return { routines: snapshot.routines || [] };

    case "forecast_routines_cashflow": {
      const days = Math.max(1, Math.min(30, Number(args?.days) || 7));
      const liquid = (snapshot.balances || []).reduce(
        (acc, b) => acc + (Number.parseFloat(b.usdEquivalent) || 0),
        0
      );
      let projected = 0;
      for (const r of snapshot.routines || []) {
        if (!r.enabled) continue;
        const runs =
          r.frequency === "daily" ? days : r.frequency === "weekly" ? Math.floor((days - 1) / 7) + 1 : Math.round((days * 5) / 7);
        projected += toUsdWeb(r.sourceCurrency, Number.parseFloat(r.amount) || 0) * runs;
      }
      const covered = liquid >= projected;
      actionsTaken.push({
        tool: name,
        label: `Proyección ${days}d: USD ${projected.toFixed(2)}`,
        status: covered ? "ok" : "blocked",
      });
      return { ok: true, horizonDays: days, totalProjectedUsd: projected.toFixed(2), availableLiquidUsd: liquid.toFixed(2), covered };
    }

    case "update_spending_rules": {
      if (args?.always_require_approval === false) {
        actionsTaken.push({ tool: name, label: "Bloqueo inviolable: OTP obligatorio", status: "blocked" });
        return { ok: false, error: "Bloqueo inviolable: alwaysRequireApproval nunca puede desactivarse." };
      }
      const curPerTx = Number.parseFloat(rules.perTxLimitUsd) || 150;
      const curDaily = Number.parseFloat(rules.dailyLimitUsd) || 300;
      const nextPerTx = args?.per_tx_limit_usd != null ? Number(args.per_tx_limit_usd) : null;
      const nextDaily = args?.daily_limit_usd != null ? Number(args.daily_limit_usd) : null;
      if ((nextPerTx && nextPerTx > curPerTx) || (nextDaily && nextDaily > curDaily)) {
        if (!allowLimitIncrease) {
          actionsTaken.push({ tool: name, label: "Suba silenciosa de topes bloqueada", status: "blocked" });
          return { ok: false, error: "Bloqueo preventivo: para subir topes debes pedirlo explícitamente por separado." };
        }
        turnGuard.relaxedRulesThisTurn = true;
      }
      if (rules.trustedContactsOnly && args?.trusted_contacts_only === false) {
        if (!allowDisableContacts) {
          actionsTaken.push({ tool: name, label: "Relajación de contactos bloqueada", status: "blocked" });
          return { ok: false, error: "No se puede desactivar 'Solo contactos de confianza' sin instrucción explícita." };
        }
        turnGuard.relaxedRulesThisTurn = true;
      }
      if (rules.panicFrozen && args?.panic_frozen === false) {
        if (!allowUnfreeze) {
          actionsTaken.push({ tool: name, label: "Descongelamiento bloqueado", status: "blocked" });
          return { ok: false, error: "No se puede descongelar la cuenta sin pedido explícito." };
        }
        turnGuard.relaxedRulesThisTurn = true;
      }

      const patch = {};
      if (nextPerTx && Number.isFinite(nextPerTx) && nextPerTx >= 10 && nextPerTx <= 10000) {
        patch.perTxLimitUsd = nextPerTx.toFixed(2);
        rules.perTxLimitUsd = patch.perTxLimitUsd;
      }
      if (nextDaily && Number.isFinite(nextDaily) && nextDaily >= 20 && nextDaily <= 25000) {
        patch.dailyLimitUsd = nextDaily.toFixed(2);
        rules.dailyLimitUsd = patch.dailyLimitUsd;
      }
      if (typeof args?.trusted_contacts_only === "boolean") {
        patch.trustedContactsOnly = args.trusted_contacts_only;
        rules.trustedContactsOnly = args.trusted_contacts_only;
      }
      if (typeof args?.panic_frozen === "boolean") {
        patch.panicFrozen = args.panic_frozen;
        rules.panicFrozen = args.panic_frozen;
      }
      if (typeof args?.auto_save_on_income === "boolean") {
        patch.autoSaveOnIncome = args.auto_save_on_income;
      }
      if (args?.auto_save_percent != null) {
        patch.autoSavePercent = Math.max(0, Math.min(50, Math.round(Number(args.auto_save_percent))));
      }
      mutations.rulePatches.push(patch);
      actionsTaken.push({
        tool: name,
        label: `Reglas actualizadas (op USD ${Math.round(Number.parseFloat(rules.perTxLimitUsd))})`,
        status: "ok",
      });
      return { ok: true, rules };
    }

    case "toggle_rail_or_currency": {
      const targetType = String(args?.target_type || "");
      const value = String(args?.value || "");
      const enabled = args?.enabled !== false;
      const railMap = {
        pix: "pix",
        crypto: "crypto",
        cvu: "cvuAlias",
        cvualias: "cvuAlias",
        belotag: "belotag",
        internalswap: "internalSwap",
        piggybank: "piggyBank",
      };
      const curMap = ["ARS", "USDC", "USDT", "BRL", "BTC", "ETH"];
      const low = value.toLowerCase();
      if (targetType === "rail" || railMap[low]) {
        const rail = railMap[low] || value;
        const wasEnabled = (rules.allowedRails || []).includes(rail);
        if (enabled && !wasEnabled) {
          if (!allowEnableRail) {
            actionsTaken.push({ tool: name, label: `Habilitación bloqueada (${rail})`, status: "blocked" });
            return { ok: false, error: `Para habilitar ${rail} el usuario debe pedirlo explícitamente.` };
          }
          turnGuard.relaxedRulesThisTurn = true;
        }
        rules.allowedRails = enabled
          ? Array.from(new Set([...(rules.allowedRails || []), rail]))
          : (rules.allowedRails || []).filter((r) => r !== rail);
        mutations.rulePatches.push({ allowedRails: rules.allowedRails });
        actionsTaken.push({ tool: name, label: `${rail}: ${enabled ? "Habilitado" : "Deshabilitado"}`, status: "ok" });
        return { ok: true, allowedRails: rules.allowedRails };
      }
      const cur = value.toUpperCase();
      if (curMap.includes(cur)) {
        const wasEnabled = (rules.allowedCurrencies || []).includes(cur);
        if (enabled && !wasEnabled) {
          if (!allowEnableRail) {
            actionsTaken.push({ tool: name, label: `Habilitación bloqueada (${cur})`, status: "blocked" });
            return { ok: false, error: `Para habilitar ${cur} el usuario debe pedirlo explícitamente.` };
          }
          turnGuard.relaxedRulesThisTurn = true;
        }
        rules.allowedCurrencies = enabled
          ? Array.from(new Set([...(rules.allowedCurrencies || []), cur]))
          : (rules.allowedCurrencies || []).filter((c) => c !== cur);
        mutations.rulePatches.push({ allowedCurrencies: rules.allowedCurrencies });
        actionsTaken.push({ tool: name, label: `Moneda ${cur}: ${enabled ? "Habilitada" : "Deshabilitada"}`, status: "ok" });
        return { ok: true, allowedCurrencies: rules.allowedCurrencies };
      }
      return { ok: false, error: "Riel o moneda no reconocido." };
    }

    case "simulate_policy_check":
    case "propose_money_movement": {
      const isDryRun = name === "simulate_policy_check";
      if (!isDryRun && turnGuard.relaxedRulesThisTurn) {
        actionsTaken.push({ tool: name, label: "Bloqueado: escalada en el mismo turno", status: "blocked" });
        return {
          ok: false,
          error: "Bloqueo preventivo: no se permite relajar reglas y proponer dinero en el mismo turno.",
        };
      }
      const amt = Number.parseFloat(String(args?.amount ?? "0"));
      const src = String(args?.source_currency || "USDC").toUpperCase();
      const dst = String(args?.target_currency || "ARS").toUpperCase();
      const kind = String(args?.kind || "convertCurrency");
      if (!Number.isFinite(amt) || amt <= 0) {
        return { ok: false, error: "El monto debe ser mayor a cero." };
      }
      const usdEq = toUsdWeb(src, amt);
      const perTx = Number.parseFloat(rules.perTxLimitUsd) || 150;
      const dailyRemaining = (Number.parseFloat(rules.dailyLimitUsd) || 300) - (Number.parseFloat(rules.dailySpentUsd) || 0);
      const railNeeded =
        kind === "withdrawPix"
          ? "pix"
          : kind === "transferCrypto"
            ? "crypto"
            : kind === "transferBelotag"
              ? "belotag"
              : kind === "transferCvu"
                ? "cvuAlias"
                : kind === "fundPiggyBank"
                  ? "piggyBank"
                  : "internalSwap";

      let blockedReason = null;
      const recipient = String(args?.recipient_label || "").trim();
      const needsRecipient = ["transferBelotag", "transferCvu", "withdrawPix", "transferCrypto"].includes(kind);
      const trustedMatch = (snapshot.contacts || []).some(
        (c) =>
          c.trusted &&
          (c.name.toLowerCase().includes(recipient.toLowerCase()) ||
            c.handle.toLowerCase().includes(recipient.toLowerCase()))
      );
      const srcBalance = (snapshot.balances || []).find((b) => b.currency === src);
      const availableAmt = srcBalance ? Number.parseFloat(srcBalance.amount) || 0 : 0;

      if (rules.panicFrozen) blockedReason = "Tu cuenta tiene el botón de pánico activado.";
      else if (!(rules.allowedRails || []).includes(railNeeded))
        blockedReason = `El medio ${railNeeded} está desactivado en tus reglas.`;
      else if (!(rules.allowedCurrencies || []).includes(src) || !(rules.allowedCurrencies || []).includes(dst))
        blockedReason = `Una de las monedas (${src}/${dst}) no está habilitada en tus reglas.`;
      else if (needsRecipient && rules.trustedContactsOnly && !trustedMatch)
        blockedReason = `El destinatario '${recipient || "desconocido"}' no está en tus contactos de confianza.`;
      else if (amt > availableAmt)
        blockedReason = `Saldo insuficiente en ${src} (disponible ${availableAmt.toFixed(2)} ${src}).`;
      else if (usdEq > perTx)
        blockedReason = `Equivale a USD ${usdEq.toFixed(2)}, supera tu tope por operación de USD ${perTx.toFixed(2)}.`;
      else if (usdEq > dailyRemaining)
        blockedReason = `Supera tu disponible diario restante de USD ${dailyRemaining.toFixed(2)}.`;

      if (!isDryRun) {
        mutations.structuredProposal = {
          kind,
          sourceCurrency: src,
          targetCurrency: dst,
          amount: String(amt),
          recipientLabel: recipient,
          piggyBankId: args?.piggy_bank_id || null,
        };
        mutations.uiEffect = { type: "highlightProposal" };
      }
      actionsTaken.push({
        tool: name,
        label: blockedReason
          ? `Frenado por reglas: ${amt} ${src}`
          : isDryRun
            ? "Simulación: Reglas OK"
            : `Propuesta lista (OTP): ${amt} ${src} -> ${dst}`,
        status: blockedReason ? "blocked" : isDryRun ? "ok" : "needsApproval",
      });
      return {
        ok: true,
        dryRun: isDryRun,
        allowed: !blockedReason,
        blockedReason,
        usdEquivalent: usdEq.toFixed(2),
        requiresHumanOtp: true,
      };
    }

    case "manage_proposal":
      if (args?.action === "openApproval") {
        mutations.uiEffect = { type: "openApprovalDialog" };
        actionsTaken.push({ tool: name, label: "Ventana código Belo abierta", status: "needsApproval" });
        return { ok: true, requiresHumanOtp: true };
      }
      mutations.rejectProposal = true;
      actionsTaken.push({ tool: name, label: "Propuesta descartada", status: "ok" });
      return { ok: true };

    case "simulate_salary_deposit":
      mutations.simulateIncome = true;
      mutations.uiEffect = { type: "highlightProposal" };
      actionsTaken.push({ tool: name, label: "Cobro simulado (+$250.000 ARS)", status: "needsApproval" });
      return { ok: true, creditedArs: "250000.00" };

    case "manage_routine":
      mutations.routineAction = args;
      actionsTaken.push({ tool: name, label: `Rutina (${args?.action})`, status: "ok" });
      return { ok: true, queued: args };

    case "set_ui_mode":
      if (args?.view_mode === "pro" || args?.view_mode === "simple") {
        mutations.uiEffect = { type: "setViewMode", mode: args.view_mode };
      } else if (args?.theme === "dark" || args?.theme === "light") {
        mutations.uiEffect = { type: "setTheme", dark: args.theme === "dark" };
      } else if (args?.theme === "toggle") {
        mutations.uiEffect = { type: "toggleTheme" };
      }
      actionsTaken.push({ tool: name, label: "Interfaz actualizada", status: "ok" });
      return { ok: true };

    default:
      return { ok: false, error: `Herramienta '${name}' no disponible en web.` };
  }
}

async function runGeminiLoop(message, history, snapshot, isVoice) {
  const apiKey = (process.env.GEMINI_API_KEY || "").trim();
  if (!apiKey) return null;

  const systemPrompt = buildSystemPrompt(snapshot, isVoice);
  const tools = toolDeclarations();
  const contents = (history || []).slice(-6).map((m) => ({
    role: m.role === "assistant" ? "model" : "user",
    parts: [{ text: String(m.text || "") }],
  }));
  contents.push({ role: "user", parts: [{ text: message }] });

  const ctx = {
    snapshot: JSON.parse(JSON.stringify(snapshot || {})),
    turnGuard: createTurnGuard(message),
    mutations: { rulePatches: [], structuredProposal: null, uiEffect: { type: "none" }, liveRates: null, rejectProposal: false, simulateIncome: false, routineAction: null },
    actionsTaken: [],
  };

  let modelIdx = 0;
  let noThinkIdx = -1;

  for (let round = 0; round < 4; round += 1) {
    let roundOut = null;
    while (modelIdx < GEMINI_CASCADE.length) {
      const model = GEMINI_CASCADE[modelIdx];
      const useZeroThink = noThinkIdx !== modelIdx && !model.startsWith("gemini-3.5-flash-lite");
      const genConfig = useZeroThink
        ? { temperature: 0.2, thinkingConfig: { thinkingBudget: 0 } }
        : { temperature: 0.2 };
      try {
        const resp = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
          {
            method: "POST",
            signal: AbortSignal.timeout(6000),
            headers: {
              "Content-Type": "application/json",
              "x-goog-api-key": apiKey,
            },
            body: JSON.stringify({
              systemInstruction: { parts: [{ text: systemPrompt }] },
              contents,
              tools: [{ functionDeclarations: tools }],
              generationConfig: genConfig,
            }),
          }
        );
        const raw = await resp.text();
        if (!resp.ok) {
          if (resp.status === 400 && useZeroThink && /thinking|budget/i.test(raw)) {
            noThinkIdx = modelIdx;
            continue;
          }
          if (resp.status === 401 || resp.status === 403) return null;
          modelIdx += 1;
          continue;
        }
        const parsed = JSON.parse(raw);
        const parts = parsed?.candidates?.[0]?.content?.parts || [];
        const fnCalls = parts.filter((p) => p?.functionCall?.name);
        const text = parts
          .filter((p) => !p?.thought && typeof p?.text === "string")
          .map((p) => p.text.trim())
          .filter(Boolean)
          .join("\n");
        if (!fnCalls.length && !text) {
          modelIdx += 1;
          continue;
        }
        roundOut = { parts, fnCalls, text };
        break;
      } catch {
        modelIdx += 1;
      }
    }
    if (!roundOut) return null;
    if (!roundOut.fnCalls.length) {
      return {
        replyText: roundOut.text,
        actionsTaken: ctx.actionsTaken,
        mutations: ctx.mutations,
      };
    }
    contents.push({ role: "model", parts: roundOut.parts });
    const responseParts = [];
    for (const part of roundOut.fnCalls.slice(0, 6)) {
      const fnName = part.functionCall.name;
      const fnArgs = part.functionCall.args || {};
      const payload = await executeWebTool(fnName, fnArgs, ctx);
      responseParts.push({ functionResponse: { name: fnName, response: payload } });
    }
    contents.push({ role: "user", parts: responseParts });
  }
  return null;
}

async function runOpenRouterLoop(message, history, snapshot, isVoice) {
  const apiKey = (process.env.OPENROUTER_API_KEY || "").trim();
  if (!apiKey) return null;

  const systemPrompt = buildSystemPrompt(snapshot, isVoice);
  const tools = toolDeclarations().map((fn) => ({ type: "function", function: fn }));
  const messages = [{ role: "system", content: systemPrompt }];
  for (const m of (history || []).slice(-6)) {
    messages.push({ role: m.role === "assistant" ? "assistant" : "user", content: String(m.text || "") });
  }
  messages.push({ role: "user", content: message });

  const ctx = {
    snapshot: JSON.parse(JSON.stringify(snapshot || {})),
    turnGuard: createTurnGuard(message),
    mutations: { rulePatches: [], structuredProposal: null, uiEffect: { type: "none" }, liveRates: null, rejectProposal: false, simulateIncome: false, routineAction: null },
    actionsTaken: [],
  };

  let modelIdx = 0;
  for (let round = 0; round < 4; round += 1) {
    let roundOut = null;
    while (modelIdx < OPENROUTER_CASCADE.length) {
      const model = OPENROUTER_CASCADE[modelIdx];
      try {
        const resp = await fetch("https://openrouter.ai/api/v1/chat/completions", {
          method: "POST",
          signal: AbortSignal.timeout(10000),
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${apiKey}`,
            "HTTP-Referer": "https://belo.app",
            "X-Title": "belo Copilot",
          },
          body: JSON.stringify({ model, messages, tools, tool_choice: "auto", temperature: 0.2 }),
        });
        if (!resp.ok) {
          if (resp.status === 401 || resp.status === 403) return null;
          modelIdx += 1;
          continue;
        }
        const parsed = await resp.json();
        const msg = parsed?.choices?.[0]?.message;
        if (!msg) {
          modelIdx += 1;
          continue;
        }
        const toolCalls = Array.isArray(msg.tool_calls) ? msg.tool_calls : [];
        const text = typeof msg.content === "string" ? msg.content.trim() : "";
        if (!toolCalls.length && !text) {
          modelIdx += 1;
          continue;
        }
        roundOut = { msg, toolCalls, text };
        break;
      } catch {
        modelIdx += 1;
      }
    }
    if (!roundOut) return null;
    if (!roundOut.toolCalls.length) {
      return {
        replyText: roundOut.text,
        actionsTaken: ctx.actionsTaken,
        mutations: ctx.mutations,
      };
    }
    messages.push(roundOut.msg);
    for (const tc of roundOut.toolCalls.slice(0, 6)) {
      const fnName = tc?.function?.name || "";
      let fnArgs = {};
      try {
        fnArgs = JSON.parse(tc?.function?.arguments || "{}");
      } catch {
        fnArgs = {};
      }
      const payload = await executeWebTool(fnName, fnArgs, ctx);
      messages.push({ role: "tool", tool_call_id: tc.id || "call_0", content: JSON.stringify(payload) });
    }
  }
  return null;
}

export function getCapabilitiesPayload() {
  return {
    backend: true,
    assistantReady: Boolean((process.env.GEMINI_API_KEY || "").trim() || (process.env.OPENROUTER_API_KEY || "").trim()),
    voiceReady: Boolean((process.env.SOL_API_KEY || "").trim()),
  };
}

export async function runWebAssistantTurn({ message, history = [], snapshot = {}, isVoice = false }) {
  return (
    (await runGeminiLoop(message, history, snapshot, isVoice)) ||
    (await runOpenRouterLoop(message, history, snapshot, isVoice))
  );
}

export async function transcribeBuildSolAudio({ audioBase64, mimeType }) {
  const solKey = (process.env.SOL_API_KEY || "").trim();
  if (!solKey) {
    throw new Error("Voz BuildSol no configurada en este servidor.");
  }
  const cleanMime = String(mimeType || "audio/webm").split(";")[0].trim();
  const buf = Buffer.from(audioBase64, "base64");
  const form = new FormData();
  form.append("file", new Blob([buf], { type: cleanMime }), "voice.webm");
  form.append("model", "sol-transcribe-v1");
  form.append("language", "es");
  const t0 = Date.now();
  const resp = await fetch("https://api.buildsol.ai/v1/audio/transcriptions", {
    method: "POST",
    signal: AbortSignal.timeout(12000),
    headers: { Authorization: `Bearer ${solKey}` },
    body: form,
  });
  const json = await resp.json();
  if (!resp.ok || !json?.text) {
    const err = new Error("No escuchamos voz clara en la grabación.");
    err.status = resp.status || 422;
    throw err;
  }
  return {
    transcript: String(json.text).trim(),
    language: json.language || "es",
    model: json.model || "sol-transcribe-v1",
    latencyMs: Date.now() - t0,
  };
}

export async function speakBuildSolText({ text }) {
  const solKey = (process.env.SOL_API_KEY || "").trim();
  if (!solKey) {
    throw new Error("TTS no configurado.");
  }
  const t0 = Date.now();
  const resp = await fetch("https://api.buildsol.ai/v1/text-to-speech", {
    method: "POST",
    signal: AbortSignal.timeout(12000),
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${solKey}`,
    },
    body: JSON.stringify({
      text: String(text).trim().slice(0, 320),
      country: "AR",
      gender: "female",
      age: "young",
      speed: 1.08,
    }),
  });
  if (!resp.ok) {
    const err = new Error("No pudimos generar el audio.");
    err.status = resp.status;
    throw err;
  }
  const arr = Buffer.from(await resp.arrayBuffer());
  return {
    audioBase64: arr.toString("base64"),
    mimeType: "audio/mpeg",
    latencyMs: Date.now() - t0,
  };
}
