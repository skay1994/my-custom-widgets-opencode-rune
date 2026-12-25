const plugin = require("@opencode/plugin");
const ui = require("@opencode/ui");
const F = require("./format");
const Limits = require("./limits");
const SessionCost = require("./session-cost");
const OpenKodoPrices = require("./openkodo-prices");
const Prefs = require("./prefs");
const C = require("./cost");

module.exports = plugin.defineWindow((ctx) => {
  const System = ctx.GetService("System");
  const Sessions = ctx.GetService("Sessions");
  const prefs = Prefs.create(ctx);
  const openkodo = OpenKodoPrices.create(ctx, prefs);
  const limits = Limits.create(ctx);
  const sessionCost = SessionCost.create(ctx, { openKodoPrices: openkodo });
  const clock = ctx.CreateSignal();
  let disposed = false;
  let lastOnline = prefs.get().openkodoOnline;

  function now() {
    try {
      if (System && typeof System.Now === "function") return System.Now();
    } catch (e) { /* usa o relógio local */ }
    return Date.now();
  }

  // Texto do tooltip e do chip de custo/tokens de uma sessão (compartilhado entre header e sidebar).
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

  function render(view, props) {
    const p = prefs.get();
    const _v = limits.changed.Version() + sessionCost.changed.Version() + clock.Version() + prefs.changed.Version();
    const dir = props && typeof props.directory === "string" ? props.directory : "";
    const sections = [];

    if (p.sidebarGo) {
      const entry = limits.want(dir);
      if (entry && entry.info !== undefined && entry.info !== null) {
        const go = F.extractGo(entry.info);
        const viewData = go ? F.buildView(go, now()) : null;
        if (viewData) {
          const stale = entry.stale === true;
          const summaryHelp = viewData.windows.map((w) => w.label + ": " + w.resetHint).join("\n");
          const goRows = [
            ui.row({ key: "head", w: "full", gap: 8, justify: "between", align: "end", mb: 2 }, [
              ui.text("Go", { size: 12, weight: "semibold", color: "text-base", noWrap: true }),
              ui.text(viewData.resetText, { size: 11, color: "text-weak", truncate: true, shrink: true, textAlign: "end" }),
            ]),
          ];
          for (const w of viewData.windows) {
            goRows.push(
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
          sections.push(
            ui.col(
              {
                key: "go",
                w: "full",
                gap: 6,
                help: summaryHelp,
                helpSide: "top",
                opacity: stale ? 0.5 : undefined,
              },
              goRows,
            ),
          );
        }
      }
    }

    if (p.sidebarSession) {
      let routed = null;
      try {
        routed = Sessions && typeof Sessions.Routed === "function" ? Sessions.Routed() : null;
      } catch (e) {
        routed = null;
      }
      if (routed && routed.id) {
        const sEntry = sessionCost.want(routed.id, routed);
        if (sEntry && sEntry.info) {
          const sv = sessionView(sEntry.info, true);
          const opacity = sEntry.stale ? 0.5 : undefined;
          sections.push(
            ui.col({ key: "session", w: "full", gap: 4, opacity, help: sv.help, helpSide: "top" }, [
              ui.row({ key: "session.head", w: "full", gap: 8, justify: "between", align: "center" }, [
                ui.text("Sessão", { size: 12, weight: "semibold", color: "text-base", noWrap: true }),
                ui.text(sv.costText, { size: 11, weight: "semibold", color: "text-strong", tabular: true, textAlign: "end", noWrap: true }),
              ]),
              ui.row({ key: "session.tokens", w: "full", gap: 8, justify: "between", align: "center" }, [
                ui.text("Tokens", { size: 11, color: "text-weak", noWrap: true }),
                ui.text(sv.tokenText + " tok", { size: 11, color: "text-base", tabular: true, textAlign: "end", noWrap: true }),
              ]),
            ]),
          );
        }
      }
    }

    if (!sections.length) return undefined;
    return ui.col({ key: "sidebar-stats", w: "full", gap: 8, px: 8, pt: 8, pb: 6 }, sections);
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

  function renderSettings(view, props) {
    const p = prefs.get();
    const _v = prefs.changed.Version() + openkodo.changed.Version();
    const st = openkodo.status();
    let statusText = "Preços do OpenKodo: desligado";
    let statusColor = "text-weak";
    if (st.enabled) {
      if (st.loading) {
        statusText = "Buscando preços do OpenKodo…";
      } else if (st.error) {
        statusText = "Falha ao buscar preços do OpenKodo: " + st.error;
        statusColor = "status-danger";
      } else if (st.at) {
        let when = "";
        try { when = new Date(st.at).toLocaleString("pt-BR"); } catch (e) { when = String(st.at); }
        statusText = "Preços do OpenKodo: " + st.count + " modelos · atualizado " + when;
      } else {
        statusText = "Preços do OpenKodo: ainda não buscado";
      }
    }
    const sw = (key, pref, title, desc, id) =>
      ui.settingsRow({ key: id + ".row", id: id, title: title, description: desc }, [
        ui.switch({
          key: id + ".sw",
          checked: prefs.get()[pref],
          onChange: (ev) => prefs.set(pref, !!(ev && ev.checked)),
        }),
      ]);
    return ui.col({ key: "sidebar-stats-settings", w: "full", gap: 16 }, [
      ui.settingsList({ key: "widgets", title: "Widgets ativos" }, [
        sw("sidebarGo", "sidebarGo", "Limites do OpenCode Go — barra lateral", "Bloco 5h/Semana/Mês com reset e hover no rodapé da sidebar.", "widget-sidebar-go"),
        sw("sidebarSession", "sidebarSession", "Sessão ativa — barra lateral", "Custo total e tokens da sessão ativa (com subagentes) no rodapé da sidebar.", "widget-sidebar-session"),
        sw("headerCost", "headerCost", "Chip de custo/tokens — cabeçalho da sessão", "Custo estimado + tokens totais ao lado do contador de contexto.", "widget-header-cost"),
      ]),
      ui.settingsList({ key: "prices", title: "Preços" }, [
        sw(
          "openkodoOnline",
          "openkodoOnline",
          "Buscar preços do OpenKodo online",
          "Consulta https://api.openkodo.dev/api/public/models a cada 6 h (capability network). Preços definidos no opencode.jsonc têm prioridade.",
          "widget-openkodo-online",
        ),
      ]),
      ui.row({ key: "prices-status", w: "full", gap: 10, align: "center" }, [
        ui.text(statusText, { key: "prices-status.text", size: 12, color: statusColor, grow: 1, shrink: true, wrap: true }),
        ui.button({
          key: "openkodo-refresh",
          text: "Atualizar preços agora",
          variant: "secondary",
          size: "small",
          disabled: !p.openkodoOnline || st.loading,
          onPress: () => { if (p.openkodoOnline) openkodo.refresh(); },
        }),
      ]),
    ]);
  }

  ctx.AddSlot({ id: "sidebar", at: "sidebar.footer", render });
  ctx.AddSlot({ id: "session-cost", at: "session.header", order: -5, render: renderSessionCost });

  if (typeof ctx.AddSettingsPage === "function") {
    ctx.AddSettingsPage({
      id: "sidebar-stats",
      title: "Estatísticas da barra",
      description: "Widgets de limites, custo e tokens no OpenCode Rune.",
      icon: "window-analytics",
      entries: [
        { id: "widget-sidebar-go", title: "Limites do OpenCode Go — barra lateral", keywords: "go sidebar limite quota" },
        { id: "widget-sidebar-session", title: "Sessão ativa — barra lateral", keywords: "sessão custo tokens sidebar" },
        { id: "widget-header-cost", title: "Chip de custo/tokens — cabeçalho", keywords: "cabeçalho header custo tokens" },
        { id: "widget-openkodo-online", title: "Preços do OpenKodo online", keywords: "openkodo preço preços online" },
      ],
      render: (view, props) => renderSettings(view, props),
    });
  }

  // Mudanças de preferência: revalida custo e liga/desliga a busca de preços do OpenKodo.
  prefs.changed.Connect(() => {
    sessionCost.invalidate();
    const p = prefs.get();
    if (p.openkodoOnline !== lastOnline) {
      lastOnline = p.openkodoOnline;
      if (p.openkodoOnline) openkodo.refresh();
      else openkodo.clear();
    }
  });
  openkodo.changed.Connect(() => {
    sessionCost.invalidate();
  });
  if (prefs.get().openkodoOnline) openkodo.refresh();

  if (ctx.Disposing && typeof ctx.Disposing.Connect === "function") {
    try {
      ctx.Disposing.Connect(() => { disposed = true; });
    } catch (e) { /* ignore */ }
  }

  // Atualiza o countdown dos resets sem precisar de novo fetch.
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
