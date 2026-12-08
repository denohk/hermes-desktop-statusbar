/**
 * hermes-desktop-statusbar — CLI-style status bar for the Hermes desktop app.
 *
 * Renders, in the desktop status bar:
 *
 *   deepseek-v4.1-flash │ [████░░░░░░] 42% │ 12.3k/200k │ ◎ 87% │ ↑42 t/s │ ↑1.2k ↓340
 *   ＋ 新對話 (New)   ■ 停止 (Stop)   ☰ 會話 (Sessions)
 *
 * Data sources
 *   - host.state.focusedUsage  — live-streamed UsageStats (updates mid-turn)
 *   - session.stats RPC        — polled every 5s; the raw usage_stats dict is mapped
 *                                onto the tui usage shape, so the context % and t/s
 *                                are populated the moment a session opens
 *   - session.active_list RPC  — polled every 5s; reports each session's live turn
 *                                state (working / waiting / starting / idle), so the
 *                                bar shows WHICH sessions are actually using the LLM
 *                                when several have pending work. The chip adds a ▶N
 *                                segment (N = non-idle sessions) and the click detail
 *                                lists them; the ☰ list badges each row.
 *                                The focused session's OWN model from this feed also
 *                                overrides host.state.model for the model segment:
 *                                host.state.model is the composer picker value (a
 *                                persisted UI pick), which can lag behind the model
 *                                the gateway actually ran.
 *
 * Actions
 *   ＋  navigate to the new-chat route
 *   ■  session.interrupt on the focused session (disabled when idle)
 *   ☰  recent sessions from session.active_list (live states); click to jump
 *
 * Install: copy this folder to <HERMES_HOME>/desktop-plugins/hermes-desktop-statusbar/
 * then run "Reload desktop plugins" from the command palette (Ctrl/Cmd+K).
 *
 * Only @hermes/plugin-sdk, react and react/jsx-runtime resolve here — the file
 * is loaded uncompiled, so UI is built with jsx() calls, not JSX syntax.
 */

import { haptic, host, STATUSBAR_AREAS, useValue } from '@hermes/plugin-sdk'
import { jsx, jsxs } from 'react/jsx-runtime'
import { useEffect, useState } from 'react'

const ID = 'hermes-desktop-statusbar'

function num(v) {
  return typeof v === 'number' && Number.isFinite(v) ? v : null
}

/** 12345 → 12.3k, 1234567 → 1.2M */
function kfmt(n) {
  const v = num(n) || 0
  if (v >= 1000000) return (v / 1000000).toFixed(1) + 'M'
  if (v >= 1000) return (v / 1000).toFixed(1) + 'k'
  return String(Math.round(v))
}

/** ██████░░░░ — same visual language as the CLI status bar. */
function contextBar(percent, width = 10) {
  const b = Math.max(0, Math.min(100, percent ?? 0))
  const filled = Math.round((b / 100) * width)
  return '█'.repeat(filled) + '░'.repeat(width - filled)
}

/** Live usage wins; the RPC snapshot fills whatever the stream hasn't reported yet. */
function merge(live, snapshot) {
  if (!live) return snapshot || {}
  if (!snapshot) return live
  const out = { ...snapshot, ...live }
  const keys = [
    'context_used',
    'context_max',
    'context_percent',
    'cache_hit_pct',
    'avg_tps',
    'input',
    'output',
    'total',
    'cost_usd'
  ]
  for (const k of keys) {
    if (num(out[k]) == null && num(snapshot[k]) != null) out[k] = snapshot[k]
  }
  return out
}

const chipBtn = {
  display: 'inline-flex',
  alignItems: 'center',
  height: '100%',
  padding: '0 6px',
  fontSize: '0.6875rem',
  lineHeight: 1,
  color: 'var(--ui-text-secondary)',
  background: 'transparent',
  border: 'none',
  cursor: 'pointer'
}

/** Per-session turn state from session.active_list: what the badge shows. */
const TURN_BADGE = {
  working: { icon: '●', label: 'working', color: 'var(--ui-success, #3fb950)' },
  waiting: { icon: '◔', label: 'waiting', color: 'var(--ui-warn, #d29922)' },
  starting: { icon: '○', label: 'starting', color: 'var(--ui-text-tertiary, var(--ui-text-secondary))' }
}

function SessionsList({ onClose }) {
  const [rows, setRows] = useState(null)
  const [err, setErr] = useState('')

  useEffect(() => {
    let alive = true
    host
      // session.active_list: every live session + its turn state (working /
      // waiting / starting / idle). No params allowed beyond profile/current
      // session id — pass {}.
      .request('session.active_list', {})
      .then(r => {
        if (!alive) return
        const all = (r && r.sessions) || []
        setRows(
          all
            .filter(s => s && s.id)
            .sort((a, b) => (b.last_active || 0) - (a.last_active || 0))
            .slice(0, 12)
        )
      })
      .catch(e => {
        if (!alive) return
        setRows([])
        setErr(String((e && e.message) || e))
      })
    return () => {
      alive = false
    }
  }, [])

  const items = [
    jsx(
      'div',
      {
        style: { padding: '4px 7px', fontSize: '0.6875rem', color: 'var(--ui-text-quaternary)' },
        children: 'Recent sessions (● using the LLM)'
      },
      'hdr'
    )
  ]

  if (rows === null) {
    items.push(
      jsx(
        'div',
        {
          style: { padding: '6px 7px', fontSize: '0.75rem', color: 'var(--ui-text-quaternary)' },
          children: 'Loading…'
        },
        'loading'
      )
    )
  } else if (rows.length === 0) {
    items.push(
      jsx(
        'div',
        {
          style: { padding: '6px 7px', fontSize: '0.75rem', color: 'var(--ui-text-quaternary)' },
          children: err ? 'Failed: ' + err : 'No sessions'
        },
        'empty'
      )
    )
  } else {
    for (const s of rows) {
      items.push(
        jsx(
          'button',
          {
            type: 'button',
            onClick: () => {
              haptic('tap')
              if (s && s.id) host.navigate('/' + s.id)
              onClose()
            },
            style: {
              display: 'block',
              width: '100%',
              textAlign: 'left',
              padding: '5px 7px',
              fontSize: '0.75rem',
              color: 'var(--ui-text-secondary)',
              background: 'transparent',
              border: 'none',
              borderRadius: '4px',
              cursor: 'pointer',
              whiteSpace: 'nowrap',
              overflow: 'hidden',
              textOverflow: 'ellipsis'
            },
            onMouseEnter: e => {
              e.currentTarget.style.background = 'var(--chrome-action-hover)'
            },
            onMouseLeave: e => {
              e.currentTarget.style.background = 'transparent'
            },
            children: [
              jsx('span', {
                style: {
                  display: 'inline-block',
                  width: '1.2em',
                  textAlign: 'center',
                  color: TURN_BADGE[s.status] ? TURN_BADGE[s.status].color : 'var(--ui-text-quaternary)',
                  flexShrink: 0
                },
                children: s.status && TURN_BADGE[s.status] ? TURN_BADGE[s.status].icon : ' '
              }, 'badge-' + s.id),
              jsx('span', {
                style: {
                  overflow: 'hidden',
                  textOverflow: 'ellipsis'
                },
                children: (s.title || s.id) + (s.model ? '  · ' + s.model : '') +
                  (s.status && TURN_BADGE[s.status] ? '  ' + TURN_BADGE[s.status].label : '')
              }, 'label-' + s.id)
            ]
          },
          s.id
        )
      )
    }
  }

  return jsx('div', {
    style: {
      position: 'absolute',
      bottom: '100%',
      right: 0,
      marginBottom: '4px',
      width: '320px',
      maxHeight: '320px',
      overflowY: 'auto',
      padding: '4px',
      background: 'var(--ui-bg-elevated, var(--ui-bg))',
      border: '1px solid var(--ui-stroke-secondary)',
      borderRadius: '6px',
      boxShadow: '0 8px 24px rgba(0,0,0,0.35)',
      zIndex: 60
    },
    children: items
  })
}

function StatusBarChip() {
  const hostModel = useValue(host.state.model)
  const live = useValue(host.state.focusedUsage)
  const busy = useValue(host.state.busy)
  const runtimeId = useValue(host.state.focusedSessionId)
  const [snapshot, setSnapshot] = useState(null)
  const [open, setOpen] = useState(false)
  // Every live session + its turn state. Kept whole (idle rows included) so the
  // focused session's OWN model can be read out of it: host.state.model is the
  // desktop COMPOSER picker value (persisted in localStorage, and deliberately
  // not repainted from the session on open), so it can sit at a stale model
  // while the gateway has long since run a different one.
  const [liveRows, setLiveRows] = useState([])

  // Which sessions are actually using the LLM right now: poll the gateway's
  // live turn states. working = generating/running tools, waiting = blocked
  // on a question, starting = queued. Everything else is idle.
  useEffect(() => {
    let alive = true
    const tick = () => {
      host
        .request('session.active_list', {})
        .then(r => {
          if (!alive) return
          const all = (r && r.sessions) || []
          setLiveRows(all.filter(s => s && s.id))
        })
        .catch(() => {})
    }
    tick()
    const id = setInterval(tick, 5000)
    return () => {
      alive = false
      clearInterval(id)
    }
  }, [])

  useEffect(() => {
    let alive = true
    const tick = () => {
      if (!runtimeId) return
      host
        // Gateway RPC verb is `session.stats` (returns the raw usage_stats dict;
        // `session.usage` is an EVENT type, not a verb — polling it always rejects).
        // Map the raw shape onto the tui `usage` shape the chip renders.
        .request('session.stats', { session_id: runtimeId })
        .then(raw => {
          if (!alive || !raw || typeof raw !== 'object') return
          const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : 0)
          const used = num(raw.context_tokens) || num(raw.last_prompt_tokens)
          const max = num(raw.context_length)
          const prompt = num(raw.prompt_tokens)
          const cacheRead = num(raw.cache_read_tokens)
          const snapshot = {
            model: raw.model || undefined,
            provider: raw.provider || undefined,
            context_used: used,
            context_max: max,
            context_percent: max > 0 ? Math.min(100, Math.max(0, (used / max) * 100)) : undefined,
            context_source: raw.context_source,
            context_estimated: raw.context_source ? raw.context_source !== 'provider_usage' : undefined,
            cache_hit_pct: prompt > 0 && cacheRead > 0 ? Math.min(100, (cacheRead / prompt) * 100) : undefined,
            avg_tps: typeof raw.tokens_per_s === 'number' ? raw.tokens_per_s : undefined,
            avg_latency_s: typeof raw.avg_latency_s === 'number' ? raw.avg_latency_s : undefined,
            input: num(raw.input_tokens),
            output: num(raw.output_tokens),
            total: num(raw.total_tokens)
          }
          setSnapshot(snapshot)
        })
        .catch(() => {})
    }
    tick()
    const id = setInterval(tick, 5000)
    return () => {
      alive = false
      clearInterval(id)
    }
  }, [runtimeId])

  const u = merge(live, snapshot)
  // The session's own model wins over the composer picker value: the gateway
  // row is what actually answered the last turn, while host.state.model is a
  // persisted UI pick that can lag behind (switched elsewhere, or the app
  // reloaded before the picker was repainted).
  const focusedRow = runtimeId ? liveRows.find(r => r.id === runtimeId) : null
  const model = (focusedRow && focusedRow.model) || hostModel
  const busyRows = liveRows.filter(r => r.status && r.status !== 'idle')
  const pct = num(u.context_percent)
  const used = num(u.context_used) || 0
  const max = num(u.context_max) || 0
  const cache = num(u.cache_hit_pct)
  const tps = num(u.avg_tps)

  const segs = []
  if (model) segs.push(String(model).split('/').pop())
  if (busyRows.length > 0) segs.push('▶' + busyRows.length + ' busy')
  if (pct != null) segs.push('[' + contextBar(pct) + '] ' + (u.context_estimated ? '~' : '') + Math.round(pct) + '%')
  if (max > 0) segs.push(kfmt(used) + '/' + kfmt(max))
  if (cache != null) segs.push('◎ ' + Math.round(cache) + '%')
  if (tps != null && tps > 0) segs.push('↑ ' + Math.round(tps) + ' t/s')
  segs.push('↑' + kfmt(u.input) + ' ↓' + kfmt(u.output))
  const text = segs.join('  │  ')

  const busyDetail =
    busyRows.length > 0
      ? '\nusing the LLM now (' + busyRows.length + '):\n' +
        busyRows
          .map(s => '  ' + (s.status === 'working' ? '●' : s.status === 'waiting' ? '◔' : '○') +
            ' ' + (s.title || s.id) + (s.model ? ' — ' + s.model : '') +
            (s.status === 'waiting' ? ' (waiting for you)' : ''))
          .join('\n')
      : ''

  const detail =
    'model: ' + (model || '?') + busyDetail +
    '\ncontext: ' + kfmt(used) + ' / ' + kfmt(max) + ' (' + (pct == null ? '?' : Math.round(pct)) + '%)' +
    (cache != null ? '\ncache hit: ' + Math.round(cache) + '%' : '') +
    (tps != null ? '\nspeed: ' + Math.round(tps) + ' t/s' : '') +
    '\ntokens: ↑' + kfmt(u.input) + ' ↓' + kfmt(u.output) +
    (num(u.cost_usd) != null ? '\ncost: $' + Number(u.cost_usd).toFixed(4) : '')

  return jsxs('div', {
    style: { position: 'relative', display: 'inline-flex', alignItems: 'center', height: '100%' },
    children: [
      jsx('button', {
        type: 'button',
        title: detail,
        onClick: () => {
          haptic('tap')
          host.notify({ kind: 'info', message: detail })
        },
        style: {
          ...chipBtn,
          maxWidth: '620px',
          overflow: 'hidden',
          whiteSpace: 'nowrap',
          textOverflow: 'ellipsis',
          fontVariantNumeric: 'tabular-nums'
        },
        children: text
      }),
      jsx('button', {
        type: 'button',
        title: 'New chat',
        onClick: () => {
          haptic('tap')
          host.navigate('/')
        },
        style: chipBtn,
        children: '＋'
      }),
      jsx('button', {
        type: 'button',
        title: busy ? 'Stop the current turn' : 'Nothing running',
        disabled: !busy,
        onClick: () => {
          if (!busy) return
          haptic('tap')
          host.request('session.interrupt', { session_id: runtimeId }).catch(() => {})
        },
        style: {
          ...chipBtn,
          color: busy ? 'var(--ui-warn, var(--ui-text))' : 'var(--ui-text-quaternary)',
          cursor: busy ? 'pointer' : 'default'
        },
        children: '■'
      }),
      jsx('button', {
        type: 'button',
        title: 'Recent sessions',
        onClick: () => {
          haptic('tap')
          setOpen(v => !v)
        },
        style: chipBtn,
        children: '☰'
      }),
      open ? jsx(SessionsList, { onClose: () => setOpen(false) }) : null
    ]
  })
}

export default {
  id: ID,
  name: 'Desktop Status Bar',
  register(ctx) {
    ctx.register({
      id: 'chip',
      area: STATUSBAR_AREAS.right,
      order: 140,
      render: () => jsx(StatusBarChip, {})
    })
  }
}
