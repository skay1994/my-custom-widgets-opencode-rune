const plugin = require("@opencode/plugin");
const ui = require("@opencode/ui");
const F = require("./format");
const Limits = require("./limits");
const SessionCost = require("./session-cost");
const PriceBook = require("./price-book");
const OpenCodePrices = require("./opencode-prices");
const OpenKodoPrices = require("./openkodo-prices");
const OpenKodoQuota = require("./openkodo-quota");
const Prefs = require("./prefs");
const C = require("./cost");

module.exports = plugin.defineWindow((ctx) => {
  const System = ctx.GetService("System");
  const Sessions = ctx.GetService("Sessions");
  const Secrets = ctx.GetService("Secrets");
  const prefs = Prefs.create(ctx);

  const priceBook = PriceBook.create(ctx);
  const opencodePrices = OpenCodePrices.create(ctx);
  const openkodo = OpenKodoPrices.create(ctx, prefs);
  priceBook.register(opencodePrices);
  priceBook.register(openkodo);

  const quota = OpenKodoQuota.create(ctx, prefs);
  const limits = Limits.create(ctx);
  const sessionCost = SessionCost.create(ctx, { priceBook });
  const clock = ctx.CreateSignal();
  const uiState = ctx.CreateSignal();
  let disposed = false;
  let lastOnline = prefs.get().openkodoOnline;
  let lastKodo = prefs.get().sidebarKodo;
  let keyEd = null;
  let keyState = { checked: false, has: false };
  let quotaMsg = "";
  const openSections = { opencode: true, openkodo: true };

  function now() {
    try {
      if (System && typeof System.Now === "function") return System.Now();
    } catch (e) { /* usa o relógio local */ }
    return Date.now();
  }

  function fmtTime(ms) {
    try { return new Date(ms).toLocaleString("pt-BR"); } catch (e) { return String(ms); }
  }

  function keyEditor() {
    if (!keyEd && typeof ctx.CreateEditor === "function") {
      try { keyEd = ctx.CreateEditor(""); } catch (e) { keyEd = null; }
    }
    return keyEd;
  }

  function secretsAvailable() {
    if (!Secrets || typeof Secrets.GetAsync !== "function" || typeof Secrets.SetAsync !== "function") return false;
    try {
      return typeof Secrets.Available === "function" ? Secrets.Available() !== false : true;
    } catch (e) {
      return false;
    }
  }

  function readKeyState() {
    if (!Secrets || typeof Secrets.GetAsync !== "function") {
      keyState = { checked: true, has: false };
      return;
    }
    try {
      Promise.resolve(Secrets.GetAsync(OpenKodoQuota.KEY_NAME)).then(
        (v) => {
          keyState = { checked: true, has: typeof v === "string" && v.length > 0 };
          try { uiState.Fire(); } catch (e) { /* ignore */ }
        },
        () => {
          keyState = { checked: true, has: false };
          try { uiState.Fire(); } catch (e) { /* ignore */ }
        },
      );
    } catch (e) {
      keyState = { checked: true, has: false };
    }
  }

  function saveKey() {
    if (!secretsAvailable()) {
      quotaMsg = "Keychain indisponível: serviço Secrets não está acessível.";
      try { uiState.Fire(); } catch (e) { /* ignore */ }
      return;
    }
    const ed = keyEditor();
    const raw = ed && typeof ed.Text === "function" ? String(ed.Text() || "").trim() : "";
    if (!raw) {
      quotaMsg = "Cole a chave ok_live_… primeiro.";
      try { uiState.Fire(); } catch (e) { /* ignore */ }
      return;
    }
    const run = async () => {
      let ok = false;
      try { ok = await Secrets.SetAsync(OpenKodoQuota.KEY_NAME, raw); } catch (e) { ok = false; }
      if (ok) {
        try { if (ed && typeof ed.SetText === "function") ed.SetText(""); } catch (e) { /* ignore */ }
        keyState = { checked: true, has: true };
        quotaMsg = "Chave salva no keychain.";
        quota.keyUpdated();
      } else {
        quotaMsg = "Não foi possível salvar a chave no keychain.";
      }
      try { uiState.Fire(); } catch (e) { /* ignore */ }
    };
    if (typeof task !== "undefined" && task && typeof task.spawn === "function") task.spawn(run);
    else Promise.resolve().then(run);
  }

  function removeKey() {
    if (!Secrets || typeof Secrets.DeleteAsync !== "function") return;
    const run = async () => {
      let ok = false;
      try { ok = await Secrets.DeleteAsync(OpenKodoQuota.KEY_NAME); } catch (e) { ok = false; }
      keyState = { checked: true, has: false };
      quotaMsg = ok ? "Chave removida." : "Não foi possível remover a chave.";
      quota.keyUpdated();
      quota.clear();
      try { uiState.Fire(); } catch (e) { /* ignore */ }
    };
    if (typeof task !== "undefined" && task && typeof task.spawn === "function") task.spawn(run);
    else Promise.resolve().then(run);
  }

  function sessionView(info, compact) {
    const sub = info.subagents && info.subagents.sessions > 0 ? info.subagents : null;
    const scope = sub ? "sessão + subagentes" : "sessão";
    const estimate = info.totalEstimate;
    const totalCost = estimate !== null ? estimate : info.totalReal;
    const costText = (estimate !== null ? "≈ " : "") + C.fmtUsd(totalCost);
    const tokenText = C.fmtTokens(info.totalTokens);
    const chipText = costText + " · " + tokenText + (compact ? "" : " tok");

    const lines = [];
    if (estimate !== null) {
      lines.push(
        "Custo de API estimado (" + scope + "): " + C.fmtUsd(estimate) +
          (info.partial ? " (parcial)" : ""),
      );
    }
    lines.push("Custo real informado pelo OpenCode: " + C.fmtUsd(info.totalReal));
    lines.push("Tokens totais (" + scope + "): " + C.fmtTokens(info.totalTokens));
    lines.push(
      "Tokens: entrada " + C.fmtTokens(info.tokens.input) +
        " · saída " + C.fmtTokens(info.tokens.output) +
        " · raciocínio " + C.fmtTokens(info.tokens.reasoning) +
        " · cache lido " + C.fmtTokens(info.tokens.cache.read) +
        " · cache escrito " + C.fmtTokens(info.tokens.cache.write),
    );
    if (sub) {
      lines.push(
        "Subagentes: " + sub.sessions + (sub.sessions === 1 ? " sessão" : " sessões") +
          " · " + C.fmtTokens(sub.totalTokens) + " tokens" +
          (sub.totalEstimate !== null ? " · ≈ " + C.fmtUsd(sub.totalEstimate) : ""),
      );
    }
    lines.push(
      "Média por resposta (principal): " +
        (info.avgEstimate !== null ? C.fmtUsd(info.avgEstimate) + " · " : "") +
        C.fmtTokens(info.avgTokens) + " tokens",
    );
    lines.push(
      info.count + (info.count === 1 ? " resposta" : " respostas") + " na principal" +
        (sub ? " · " + sub.sessions + (sub.sessions === 1 ? " subagente" : " subagentes") : "") +
        " · estimado pela tabela do catálogo; Go não cobra por token.",
    );
    return { costText, tokenText, chipText, help: lines.join("\n") };
  }

  function meterSection(key, title, viewData, stale) {
    const summaryHelp = viewData.windows.map((w) => w.label + ": " + w.resetHint).join("\n");
    const rows = [
      ui.row({ key: "head", w: "full", gap: 8, justify: "between", align: "end", mb: 2 }, [
        ui.text(title, { size: 12, weight: "semibold", color: "text-base", noWrap: true }),
        ui.text(viewData.resetText, { size: 11, color: "text-weak", truncate: true, shrink: true, textAlign: "end" }),
      ]),
    ];
    for (const w of viewData.windows) {
      rows.push(
        ui.row({ key: w.key, w: "full", gap: 8, align: "center", help: w.resetHint, helpSide: "top" }, [
          ui.text(w.label, { size: 11, color: "text-weak", noWrap: true, w: 44, help: w.resetHint, helpSide: "top" }),
          ui.box({ key: w.key + ".track", grow: 1, w: 0, shrink: true, help: w.resetHint, helpSide: "top" }, [
            ui.progressBar({
              key: w.key + ".bar",
              w: "full",
              value: w.pct,
              max: 100,
              tone: w.tone,
              height: 4,
              label: w.label + ": " + w.pct + "% restante",
              help: w.resetHint,
              helpSide: "top",
            }),
          ]),
          ui.text(String(w.pct) + "%", {
            size: 11,
            weight: "semibold",
            color: w.textColor,
            tabular: true,
            textAlign: "end",
            minW: 34,
            noWrap: true,
            help: w.resetHint,
            helpSide: "top",
          }),
        ]),
      );
    }
    return ui.col({ key, w: "full", gap: 6, help: summaryHelp, helpSide: "top", opacity: stale ? 0.5 : undefined }, rows);
  }

  function render(view, props) {
    const p = prefs.get();
    const _v =
      limits.changed.Version() + quota.changed.Version() + clock.Version() +
      prefs.changed.Version() + uiState.Version();
    const dir = props && typeof props.directory === "string" ? props.directory : "";
    const sections = [];

    if (p.sidebarGo) {
      const entry = limits.want(dir);
      if (entry && entry.info !== undefined && entry.info !== null) {
        const go = F.extractGo(entry.info);
        const viewData = go ? F.buildView(go, now()) : null;
        if (viewData) sections.push(meterSection("go", "Go", viewData, entry.stale === true));
      }
    }

    if (p.sidebarKodo) {
      const q = quota.want();
      if (q && q.info) {
        const viewData = OpenKodoQuota.buildView(q.info, now());
        if (viewData) sections.push(meterSection("kodo", "Kodo", viewData, q.stale === true));
      }
    }

    if (!sections.length) return undefined;
    return ui.col({ key: "sidebar-stats", w: "full", gap: 10, px: 8, pt: 8, pb: 6 }, sections);
  }

  function renderSessionCost(view, props) {
    const p = prefs.get();
    const _v = sessionCost.changed.Version() + prefs.changed.Version();
    if (!p.headerCost) return undefined;
    const sid = props && typeof props.sessionId === "string" ? props.sessionId : "";
    if (!sid) return undefined;
    const session = Sessions && typeof Sessions.Get === "function" ? Sessions.Get(sid) : null;
    const entry = sessionCost.want(sid, session);
    if (!entry || !entry.info) return undefined;
    const compact = !!(props && props.compact);
    const sv = sessionView(entry.info, compact);
    return ui.row(
      {
        key: "session-cost-chip",
        gap: 5,
        align: "center",
        help: sv.help,
        helpSide: "bottom",
        opacity: entry.stale ? 0.5 : undefined,
      },
      [ui.text(sv.chipText, { size: 12, color: "text-muted", tabular: true, noWrap: true })],
    );
  }

  function priceStatusText(src) {
    if (!src) return { text: "Fonte de preços não registrada.", color: "text-weak" };
    if (!src.enabled) return { text: src.label + ": desligado", color: "text-weak" };
    if (src.loading) return { text: "Buscando preços — " + src.label + "…", color: "text-weak" };
    if (src.error) return { text: "Falha ao buscar preços — " + src.label + ": " + src.error, color: "status-danger" };
    if (src.at) return { text: "Preços — " + src.label + ": " + (src.count || 0) + " modelos · atualizado " + fmtTime(src.at), color: "text-weak" };
    return { text: "Preços — " + src.label + ": ainda não buscado", color: "text-weak" };
  }

  function renderSettings(view, props) {
    const p = prefs.get();
    const _v = prefs.changed.Version() + priceBook.changed.Version() + quota.changed.Version() + uiState.Version();
    const qst = quota.status();
    const canSecrets = secretsAvailable();
    const ocStatus = priceStatusText(priceBook.status("opencode"));
    const okStatus = priceStatusText(priceBook.status("openkodo"));

    let keyLine = "Chave OpenKodo: ";
    if (!canSecrets) keyLine += "keychain do sistema indisponível (Secrets)";
    else if (!keyState.checked) keyLine += "verificando…";
    else keyLine += keyState.has ? "salva no keychain" : "não salva";
    if (quotaMsg) keyLine += " · " + quotaMsg;

    let quotaLine;
    if (!p.sidebarKodo) quotaLine = "Cota do OpenKodo: widget desligado";
    else if (qst.error) quotaLine = "Cota do OpenKodo: " + qst.error;
    else if (qst.info) {
      quotaLine = "Cota do OpenKodo: plano " + (qst.info.plan || "—") +
        (qst.updatedAt ? " · atualizada " + fmtTime(qst.updatedAt) : "");
    } else quotaLine = "Cota do OpenKodo: sem dados (salve a chave abaixo)";

    const sw = (pref, title, desc, id) =>
      ui.settingsRow({ key: id + ".row", id: id, title: title, description: desc }, [
        ui.switch({
          key: id + ".sw",
          checked: prefs.get()[pref],
          onChange: (ev) => prefs.set(pref, !!(ev && ev.checked)),
        }),
      ]);

    const ed = keyEditor();
    const fieldNode = ed
      ? ui.field({ key: "openkodo-key.field", editor: ed, placeholder: "ok_live_…", secure: true, w: "full" })
      : ui.text("Editor indisponível.", { key: "openkodo-key.noed", size: 12, color: "status-warning" });

    const keyButtons = ui.row({ key: "openkodo-key.buttons", w: "full", gap: 8, align: "center" }, [
      ui.button({
        key: "openkodo-key.save",
        text: "Salvar chave",
        variant: "primary",
        size: "small",
        disabled: !canSecrets,
        onPress: () => saveKey(),
      }),
      ui.button({
        key: "openkodo-key.remove",
        text: "Remover chave",
        variant: "secondary",
        size: "small",
        disabled: !canSecrets || !keyState.has,
        onPress: () => removeKey(),
      }),
    ]);

    const collapsible = (id, title, body) =>
      ui.collapsible(
        {
          key: "section-" + id,
          title: title,
          open: !!openSections[id],
          arrow: "end",
          onToggle: (ev) => {
            openSections[id] = !!(ev && ev.open);
            try { uiState.Fire(); } catch (e) { /* ignore */ }
          },
        },
        [body],
      );

    const opencodeBody = ui.col({ key: "section-opencode.body", w: "full", gap: 12 }, [
      ui.settingsList({ key: "opencode-widgets" }, [
        sw("sidebarGo", "Limites do OpenCode Go — barra lateral", "Bloco 5h/Semana/Mês com reset e hover no rodapé da sidebar.", "widget-sidebar-go"),
        sw("headerCost", "Chip de custo/tokens — cabeçalho da sessão", "Custo estimado + tokens totais ao lado do contador de contexto.", "widget-header-cost"),
      ]),
      ui.text(ocStatus.text, { key: "opencode-price-status", size: 12, color: ocStatus.color, wrap: true }),
      ui.text(
        "Preços do catálogo local do OpenCode (/api/model), padronizados pelo price-book junto com as demais fontes.",
        { key: "opencode-price-desc", size: 12, color: "text-weak", wrap: true },
      ),
    ]);

    const openkodoBody = ui.col({ key: "section-openkodo.body", w: "full", gap: 12 }, [
      ui.settingsList({ key: "openkodo-widgets" }, [
        sw("sidebarKodo", "Cota do OpenKodo — barra lateral", "Bloco 5h/Semana/Mês do plano OpenKodo no rodapé da sidebar.", "widget-sidebar-kodo"),
      ]),
      ui.settingsList({ key: "openkodo-prices-list" }, [
        sw(
          "openkodoOnline",
          "Buscar preços do OpenKodo online",
          "Consulta https://api.openkodo.dev/api/public/models a cada 6 h (capability network). Preços definidos no opencode.jsonc têm prioridade.",
          "widget-openkodo-online",
        ),
      ]),
      ui.row({ key: "prices-status", w: "full", gap: 10, align: "center" }, [
        ui.text(okStatus.text, { key: "prices-status.text", size: 12, color: okStatus.color, grow: 1, shrink: true, wrap: true }),
        ui.button({
          key: "openkodo-refresh",
          text: "Atualizar preços",
          variant: "secondary",
          size: "small",
          disabled: !p.openkodoOnline || !!(priceBook.status("openkodo") && priceBook.status("openkodo").loading),
          onPress: () => { if (p.openkodoOnline) openkodo.refresh(); },
        }),
      ]),
      ui.col({ key: "openkodo-key", w: "full", gap: 8 }, [
        ui.text("Chave da API OpenKodo", { key: "openkodo-key.title", size: 13, weight: "medium", color: "text-strong" }),
        ui.text(
          "Por que pede outra chave? O OpenCode guarda a chave do provedor openkodo no cofre interno dele e não a expõe a plugins de GUI; o Rune também só oferece ao plugin um keychain isolado (Secrets). Por isso esta chave é salva à parte no keychain do sistema (opencode.plugin.sidebar-stats), só para ler a cota em api.openkodo.ai/api/plugin/usage (somente leitura). Pode colar a mesma chave ok_live_… já usada no OpenCode — ela não é guardada em arquivo nem no Store.",
          { key: "openkodo-key.why", size: 12, color: "text-weak", wrap: true },
        ),
        fieldNode,
        keyButtons,
        ui.text(keyLine, { key: "openkodo-key.status", size: 12, color: canSecrets ? "text-weak" : "status-warning", wrap: true }),
        ui.text(quotaLine, { key: "openkodo-key.quota", size: 12, color: qst.error ? "status-danger" : "text-weak", wrap: true }),
      ]),
    ]);

    return ui.col({ key: "sidebar-stats-settings", w: "full", gap: 16 }, [
      collapsible("opencode", "OpenCode", opencodeBody),
      collapsible("openkodo", "OpenKodo", openkodoBody),
    ]);
  }

  ctx.AddSlot({ id: "sidebar", at: "sidebar.footer", render });
  ctx.AddSlot({ id: "session-cost", at: "session.header", order: -5, render: renderSessionCost });

  if (typeof ctx.AddSettingsPage === "function") {
    ctx.AddSettingsPage({
      id: "sidebar-stats",
      title: "Estatísticas da barra",
      description: "Widgets de limites, custo, tokens e cota OpenKodo no OpenCode Rune.",
      icon: "window-analytics",
      entries: [
        { id: "widget-sidebar-go", title: "Limites do OpenCode Go — barra lateral", keywords: "go sidebar limite quota" },
        { id: "widget-sidebar-kodo", title: "Cota do OpenKodo — barra lateral", keywords: "kodo openkodo quota sidebar" },
        { id: "widget-header-cost", title: "Chip de custo/tokens — cabeçalho", keywords: "cabeçalho header custo tokens" },
        { id: "widget-openkodo-online", title: "Preços do OpenKodo online", keywords: "openkodo preço preços online" },
      ],
      render: (view, props) => renderSettings(view, props),
    });
  }

  prefs.changed.Connect(() => {
    sessionCost.invalidate();
    const p = prefs.get();
    if (p.openkodoOnline !== lastOnline) {
      lastOnline = p.openkodoOnline;
      if (p.openkodoOnline) openkodo.refresh();
      else openkodo.clear();
    }
    if (p.sidebarKodo !== lastKodo) {
      lastKodo = p.sidebarKodo;
      if (!p.sidebarKodo) quota.clear();
    }
  });
  priceBook.changed.Connect(() => sessionCost.invalidate());
  if (prefs.get().openkodoOnline) openkodo.refresh();
  readKeyState();

  if (ctx.Disposing && typeof ctx.Disposing.Connect === "function") {
    try {
      ctx.Disposing.Connect(() => { disposed = true; });
    } catch (e) { /* ignore */ }
  }

  if (typeof task !== "undefined" && task && typeof task.spawn === "function") {
    task.spawn(async () => {
      while (!disposed) {
        await task.wait(15);
        if (disposed) break;
        try { clock.Fire(); } catch (e) { /* ignore */ }
      }
    });
  }
});
