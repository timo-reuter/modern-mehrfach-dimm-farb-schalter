/**
 * Modern Mehrfach-Dimm-Schalter for Home Assistant (v1.1)
 * - Identisches Design-System wie die modern-temp-card (v2.1)
 * - Vollständiger Dark- & Light-Mode-Support (inkl. heller SVG-Pendelleuchten-Bühne)
 * - Automatische Gruppenerkennung: Übernimmt Leuchten direkt aus `master_entity` (attributes.entity_id)
 * - Symmetrisches Grid für 1 bis 6+ Leuchten (Einzelmodus ohne Master, bei 2/4/6 Master über volle Breite)
 * - Ruckelfreies Pointer-Dimmen (Maus & Touch) ohne Rückspringen
 * - Live-Einstellungsmenü (Zahnrad) + YAML-Export + HA UI Card Editor
 */

const DEFAULT_PRESETS = [
  { label: 'Aus',   value: 0 },
  { label: '10 %',  value: 10 },
  { label: '45 %',  value: 45 },
  { label: '100 %', value: 100 }
];

const COLOR_PRESETS = [
  { label: 'Weiß',      hex: '#ffffff', rgb: [255, 255, 255] },
  { label: 'Warmweiß',  hex: '#ffd9a0', rgb: [255, 217, 160] },
  { label: 'Rot',       hex: '#ef4444', rgb: [239, 68, 68] },
  { label: 'Orange',    hex: '#f97316', rgb: [249, 115, 22] },
  { label: 'Gelb',      hex: '#facc15', rgb: [250, 204, 21] },
  { label: 'Grün',      hex: '#22c55e', rgb: [34, 197, 94] },
  { label: 'Türkis',    hex: '#06b6d4', rgb: [6, 182, 212] },
  { label: 'Blau',      hex: '#3b82f6', rgb: [59, 130, 246] },
  { label: 'Violett',   hex: '#a855f7', rgb: [168, 85, 247] },
  { label: 'Pink',      hex: '#ec4899', rgb: [236, 72, 153] }
];

const ACCENT_SWATCHES = [
  '#f59e0b', // Bernstein (Standard)
  '#fbbf24', // Warmes Gold
  '#f97316', // Kupfer
  '#fde68a', // Warmweiß
  '#38bdf8', // Eisblau
  '#10b981'  // Smaragd
];

class ModernMehrfachDimmFarbSchalter extends HTMLElement {
  constructor() {
    super();
    this.attachShadow({ mode: 'open' });
    this._config = {};
    this._hass = null;
    this._dragState = {};
    this._settingsOpen = false;
    this._structKey = '';
    this._resolvedEntities = [];
    this._uid = 'mmds-' + Math.random().toString(36).slice(2, 9);
  }

  static getStubConfig(hass) {
    let lights = [];
    if (hass && hass.states) {
      lights = Object.keys(hass.states)
        .filter((eid) => eid.startsWith('light.'))
        .slice(0, 3);
    }
    const entities = lights.length > 0
      ? lights.map((eid, i) => ({
          entity: eid,
          name: hass?.states[eid]?.attributes?.friendly_name || `Leuchte ${i + 1}`
        }))
      : [
          { entity: 'light.esstisch_1', name: 'Esstisch 1' },
          { entity: 'light.esstisch_2', name: 'Esstisch 2' },
          { entity: 'light.esstisch_3', name: 'Esstisch 3' }
        ];

    return {
      title: 'Esstisch',
      subtitle: '',
      master_entity: '',
      master_name: '',
      accent_color: '#f59e0b',
      layout: 'grid',
      theme: 'auto', // 'auto' | 'dark' | 'light'
      show_visual: true,
      show_presets: true,
      use_light_color: false,
      live_update: false,
      presets: DEFAULT_PRESETS.map((p) => ({ ...p })),
      entities
    };
  }

  static getConfigElement() {
    return document.createElement('modern-mehrfach-dimm-farb-schalter-editor');
  }

  setConfig(config) {
    if (!config) {
      throw new Error('Ungültige Kartenkonfiguration.');
    }

    const rawEntities = Array.isArray(config.entities) ? config.entities : [];
    const entities = rawEntities
      .map((item) => {
        if (typeof item === 'string') return { entity: item.trim(), name: '' };
        return { entity: String(item.entity || '').trim(), name: String(item.name || '').trim() };
      })
      .filter((item) => item.entity.length > 0);

    const masterEntity = config.master_entity ? String(config.master_entity).trim() : '';

    if (entities.length === 0 && !masterEntity) {
      throw new Error('Bitte entweder "entities" oder eine Gruppen-Entität unter "master_entity" angeben.');
    }

    const presets = Array.isArray(config.presets) && config.presets.length > 0
      ? config.presets.map((p) => ({
          label: String(p.label ?? `${p.value} %`),
          value: Math.max(0, Math.min(100, Math.round(Number(p.value) || 0)))
        }))
      : DEFAULT_PRESETS.map((p) => ({ ...p }));

    this._config = {
      title: config.title || 'Esstisch',
      subtitle: config.subtitle !== undefined ? String(config.subtitle) : '',
      master_entity: masterEntity,
      master_name: config.master_name ? String(config.master_name) : '',
      accent_color: config.accent_color || '#f59e0b',
      layout: config.layout === 'list' ? 'list' : 'grid',
      theme: ['dark', 'light', 'auto'].includes(config.theme) ? config.theme : 'auto',
      show_visual: config.show_visual !== false,
      show_presets: config.show_presets !== false,
      use_light_color: config.use_light_color === true,
      live_update: config.live_update === true,
      presets,
      entities
    };

    this._resolvedEntities = this._resolveEntities();
    this._syncStructureIfNeeded();

    if (this._hass) {
      this._updateState();
    }
  }

  set hass(hass) {
    this._hass = hass;
    if (!this._config.entities && !this._config.master_entity) return;

    this._resolvedEntities = this._resolveEntities();
    this._syncStructureIfNeeded();
    this._updateState();
  }

  getCardSize() {
    return this._config.show_visual ? 6 : 5;
  }

  getGridOptions() {
    return {
      columns: 'full',
      min_columns: 6
    };
  }

  /**
   * Ermittelt die aktiven Einzelleuchten:
   * 1. Falls `entities` konfiguriert ist -> diese verwenden.
   * 2. Falls nur `master_entity` angegeben ist -> automatisch aus `attributes.entity_id` der HA-Lichtgruppe auslesen.
   */
  _resolveEntities() {
    if (Array.isArray(this._config.entities) && this._config.entities.length > 0) {
      return this._config.entities;
    }

    if (this._config.master_entity && this._hass?.states?.[this._config.master_entity]) {
      const groupObj = this._hass.states[this._config.master_entity];
      const memberIds = groupObj?.attributes?.entity_id;
      if (Array.isArray(memberIds) && memberIds.length > 0) {
        return memberIds.map((eid) => ({
          entity: eid,
          name: this._hass.states[eid]?.attributes?.friendly_name || eid
        }));
      }
      // Fallback: Gruppe ist selbst nur eine einzelne Leuchte
      return [{
        entity: this._config.master_entity,
        name: groupObj?.attributes?.friendly_name || this._config.title || this._config.master_entity
      }];
    }

    if (this._config.master_entity) {
      return [{
        entity: this._config.master_entity,
        name: this._config.title || this._config.master_entity
      }];
    }

    return [];
  }

  _getAutoMeta(count) {
    const words = { 1: 'Eine', 2: 'Zwei', 3: 'Drei', 4: 'Vier', 5: 'Fünf', 6: 'Sechs' };
    const masterWords = { 2: 'Beide', 3: 'Alle drei', 4: 'Alle vier', 5: 'Alle fünf', 6: 'Alle sechs' };
    if (count === 1) {
      return {
        masterName: '',
        subtitle: 'Eine Leuchte · direkt dimmbar'
      };
    }
    return {
      masterName: masterWords[count] || `Alle ${count}`,
      subtitle: `${words[count] || count} Leuchten · einzeln und gemeinsam`
    };
  }

  _isLightMode() {
    if (this._config.theme === 'light') return true;
    if (this._config.theme === 'dark') return false;
    // Automatische Erkennung aus dem aktiven Home Assistant Theme
    if (this._hass?.themes && typeof this._hass.themes.darkMode === 'boolean') {
      return !this._hass.themes.darkMode;
    }
    return window.matchMedia && window.matchMedia('(prefers-color-scheme: light)').matches;
  }

  _syncStructureIfNeeded() {
    const nextStructKey = JSON.stringify({
      entities: this._resolvedEntities.map((e) => [e.entity, e.name]),
      master_entity: this._config.master_entity,
      master_name: this._config.master_name,
      layout: this._config.layout,
      show_visual: this._config.show_visual,
      show_presets: this._config.show_presets,
      presets: this._config.presets,
      isLight: this._isLightMode()
    });

    if (nextStructKey !== this._structKey) {
      this._structKey = nextStructKey;
      this._renderSkeleton();
    }
  }

  _esc(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  _hexToRgb(hex) {
    const clean = String(hex || '#f59e0b').trim();
    if (clean.startsWith('rgb')) {
      const m = clean.match(/(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/);
      if (m) return { r: Number(m[1]), g: Number(m[2]), b: Number(m[3]) };
    }
    const stripped = clean.replace('#', '');
    const full = stripped.length === 3
      ? stripped.split('').map((c) => c + c).join('')
      : stripped;
    const num = parseInt(full, 16);
    if (!Number.isFinite(num)) return { r: 245, g: 158, b: 11 };
    return { r: (num >> 16) & 255, g: (num >> 8) & 255, b: num & 255 };
  }

  _rgbCss(rgb, alpha = 1) {
    return alpha >= 1
      ? `rgb(${rgb.r}, ${rgb.g}, ${rgb.b})`
      : `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, ${alpha})`;
  }

  _mixWithWhite(rgb, factor) {
    return {
      r: Math.round(rgb.r + (255 - rgb.r) * factor),
      g: Math.round(rgb.g + (255 - rgb.g) * factor),
      b: Math.round(rgb.b + (255 - rgb.b) * factor)
    };
  }

  _darkenRgb(rgb, factor) {
    return {
      r: Math.round(rgb.r * factor),
      g: Math.round(rgb.g * factor),
      b: Math.round(rgb.b * factor)
    };
  }

  _getLightInfo(entityId, fallbackName) {
    const stateObj = this._hass?.states?.[entityId];
    if (!stateObj) {
      return {
        entity: entityId,
        name: fallbackName || entityId,
        exists: false,
        unavailable: true,
        on: false,
        pct: 0,
        rgb: this._hexToRgb(this._config.accent_color),
        kelvin: null
      };
    }

    const unavailable = stateObj.state === 'unavailable' || stateObj.state === 'unknown';
    const on = stateObj.state === 'on';
    const attrs = stateObj.attributes || {};
    let pct = 0;

    if (on) {
      if (typeof attrs.brightness === 'number' && Number.isFinite(attrs.brightness)) {
        pct = attrs.brightness > 0 ? Math.max(1, Math.round((attrs.brightness / 255) * 100)) : 0;
      } else {
        pct = 100;
      }
    }

    let rgb = this._hexToRgb(this._config.accent_color);
    if (this._config.use_light_color && Array.isArray(attrs.rgb_color) && attrs.rgb_color.length === 3) {
      rgb = { r: attrs.rgb_color[0], g: attrs.rgb_color[1], b: attrs.rgb_color[2] };
    }

    return {
      entity: entityId,
      name: fallbackName || attrs.friendly_name || entityId,
      exists: true,
      unavailable,
      on: on && pct > 0,
      pct,
      rgb,
      kelvin: typeof attrs.color_temp_kelvin === 'number' ? Math.round(attrs.color_temp_kelvin) : null
    };
  }

  _getEffectiveLightInfos() {
    return this._resolvedEntities.map((item, idx) => {
      const info = this._getLightInfo(item.entity, item.name);
      const drag = this._dragState[String(idx)];
      if (drag && (drag.active || Date.now() - drag.commitTs < 750)) {
        const effectivePct = drag.pct;
        if (!drag.active && Math.abs(info.pct - effectivePct) <= 2) {
          drag.commitTs = 0;
        } else {
          return { ...info, pct: effectivePct, on: effectivePct > 0 };
        }
      }
      return info;
    });
  }

  _getMasterInfo(lightInfos) {
    const autoMeta = this._getAutoMeta(lightInfos.length);
    const displayName = this._config.master_name || autoMeta.masterName || 'Alle';
    const drag = this._dragState['master'];
    let base;

    if (this._config.master_entity && this._hass?.states?.[this._config.master_entity]) {
      base = this._getLightInfo(this._config.master_entity, displayName);
    } else {
      const valid = lightInfos.filter((l) => !l.unavailable);
      const avg = valid.length > 0
        ? Math.round(valid.reduce((acc, l) => acc + l.pct, 0) / valid.length)
        : 0;
      const anyOn = valid.some((l) => l.on);
      base = {
        entity: this._resolvedEntities.map((e) => e.entity),
        name: displayName,
        exists: true,
        unavailable: valid.length === 0,
        on: anyOn,
        pct: anyOn ? Math.max(avg, 0) : 0,
        rgb: this._hexToRgb(this._config.accent_color),
        kelvin: null
      };
    }

    if (drag && (drag.active || Date.now() - drag.commitTs < 750)) {
      if (!drag.active && Math.abs(base.pct - drag.pct) <= 2) {
        drag.commitTs = 0;
      } else {
        return { ...base, pct: drag.pct, on: drag.pct > 0 };
      }
    }

    return base;
  }

  _getTargetIds(key) {
    if (key === 'master') {
      if (this._config.master_entity && this._hass?.states?.[this._config.master_entity]) {
        return [this._config.master_entity];
      }
      return this._resolvedEntities.map((e) => e.entity);
    }
    const idx = Number(key);
    const item = this._resolvedEntities[idx];
    return item ? [item.entity] : [];
  }

  _sendBrightness(targetIds, pct) {
    if (!this._hass || !targetIds || targetIds.length === 0) return;
    const clamped = Math.max(0, Math.min(100, Math.round(pct)));
    if (clamped <= 0) {
      this._hass.callService('light', 'turn_off', { entity_id: targetIds });
    } else {
      this._hass.callService('light', 'turn_on', {
        entity_id: targetIds,
        brightness_pct: clamped
      });
    }
  }

  _sendColor(targetIds, rgb) {
    if (!this._hass || !targetIds || targetIds.length === 0) return;
    if (!Array.isArray(rgb) || rgb.length !== 3) return;
    this._hass.callService('light', 'turn_on', {
      entity_id: targetIds,
      rgb_color: rgb
    });
  }

  _toggleTarget(key) {
    if (!this._hass) return;
    const targetIds = this._getTargetIds(key);
    if (targetIds.length === 0) return;

    const anyOn = targetIds.some((id) => this._hass.states?.[id]?.state === 'on');
    const nextPct = anyOn ? 0 : 100;

    if (key === 'master') {
      this._dragState['master'] = { active: false, pct: nextPct, commitTs: Date.now() };
      this._hass.callService('light', anyOn ? 'turn_off' : 'turn_on', { entity_id: targetIds });
    } else {
      this._dragState[key] = { active: false, pct: anyOn ? 0 : 50, commitTs: Date.now() };
      this._hass.callService('light', 'toggle', { entity_id: targetIds });
    }
  }

  _masterIconSvg() {
    return `
      <svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">
        <path d="M12 2v4"></path>
        <path d="M6 6h12"></path>
        <path d="M8 6v4"></path>
        <path d="M16 6v4"></path>
        <path d="M5 14a3 3 0 0 1 6 0H5z"></path>
        <path d="M13 14a3 3 0 0 1 6 0h-6z"></path>
        <path d="M9.5 18a2.5 2.5 0 0 1 5 0h-5z"></path>
        <path d="M12 6v9.5"></path>
      </svg>
    `;
  }

  _bulbIconSvg() {
    return `
      <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.95" stroke-linecap="round" stroke-linejoin="round">
        <path d="M9 18h6"></path>
        <path d="M10 22h4"></path>
        <path d="M12 2a7 7 0 0 0-4 12.74c.58.42 1 1.07 1 1.79V17h6v-.47c0-.72.42-1.37 1-1.79A7 7 0 0 0 12 2z"></path>
      </svg>
    `;
  }

  _buildPendantStageSvg() {
    const N = Math.max(1, this._resolvedEntities.length);
    const W = 820;
    const H = 102;
    const span = N === 1 ? 0 : Math.min(660, (N - 1) * 210);
    const startX = (W - span) / 2;
    const spacing = N > 1 ? span / (N - 1) : 160;
    const coneHalfW = Math.min(58, Math.max(40, spacing * 0.44));
    const spotRx = Math.min(48, Math.max(32, spacing * 0.36));
    const hitHalfW = Math.min(62, Math.max(44, spacing * 0.48));
    const pctFontSize = N >= 6 ? '10' : '11';
    const nameFontSize = N >= 6 ? '9' : '9.5';
    const railX1 = Math.max(40, startX - 62);
    const railX2 = Math.min(W - 40, startX + span + 62);

    const defs = this._resolvedEntities
      .map((_, i) => `
        <linearGradient id="${this._uid}-cone-grad-${i}" x1="0" y1="0" x2="0" y2="1">
          <stop id="${this._uid}-cone-top-${i}" offset="0%" stop-color="#f59e0b" stop-opacity="0.58" />
          <stop id="${this._uid}-cone-mid-${i}" offset="65%" stop-color="#f59e0b" stop-opacity="0.16" />
          <stop id="${this._uid}-cone-bot-${i}" offset="100%" stop-color="#f59e0b" stop-opacity="0" />
        </linearGradient>
        <radialGradient id="${this._uid}-glow-grad-${i}" cx="50%" cy="50%" r="50%">
          <stop id="${this._uid}-glow-core-${i}" offset="0%" stop-color="#fde68a" stop-opacity="0.95" />
          <stop id="${this._uid}-glow-mid-${i}" offset="45%" stop-color="#f59e0b" stop-opacity="0.35" />
          <stop id="${this._uid}-glow-out-${i}" offset="100%" stop-color="#f59e0b" stop-opacity="0" />
        </radialGradient>
      `)
      .join('');

    const lamps = this._resolvedEntities
      .map((item, i) => {
        const x = N === 1 ? W / 2 : startX + (span / (N - 1)) * i;
        const labelText = item.name || item.entity;
        return `
          <g class="svg-lamp" data-key="${i}" style="cursor:pointer;">
            <rect x="${(x - hitHalfW).toFixed(1)}" y="0" width="${(hitHalfW * 2).toFixed(1)}" height="${H}" fill="transparent" />
            <polygon id="${this._uid}-cone-${i}"
              points="${(x - 16).toFixed(1)},34 ${(x + 16).toFixed(1)},34 ${(x + coneHalfW).toFixed(1)},88 ${(x - coneHalfW).toFixed(1)},88"
              fill="url(#${this._uid}-cone-grad-${i})" opacity="0" style="transition:opacity 0.16s ease;" />
            <ellipse id="${this._uid}-spot-${i}" cx="${x.toFixed(1)}" cy="87.5" rx="${spotRx.toFixed(1)}" ry="3.4"
              fill="#f59e0b" opacity="0" style="transition:opacity 0.16s ease;" />
            <line x1="${x.toFixed(1)}" y1="9" x2="${x.toFixed(1)}" y2="22" style="stroke: var(--mmds-stage-cord);" stroke-width="1.6" />
            <circle id="${this._uid}-halo-${i}" cx="${x.toFixed(1)}" cy="35" r="23"
              fill="url(#${this._uid}-glow-grad-${i})" opacity="0" style="transition:opacity 0.16s ease;" />
            <path d="M ${(x - 20).toFixed(1)} 33 C ${(x - 20).toFixed(1)} 21, ${(x + 20).toFixed(1)} 21, ${(x + 20).toFixed(1)} 33 Z"
              style="fill: var(--mmds-stage-lamp-fill); stroke: var(--mmds-stage-lamp-stroke);" stroke-width="1.2" />
            <ellipse id="${this._uid}-bulb-${i}" cx="${x.toFixed(1)}" cy="34.4" rx="7.5" ry="3.3"
              style="fill: var(--mmds-stage-bulb-off); transition: fill 0.16s ease;" />
            <rect x="${(x - 20).toFixed(1)}" y="31.5" width="40" height="2" rx="1" style="fill: var(--mmds-stage-lamp-rim);" />
            <text id="${this._uid}-svg-pct-${i}" x="${x.toFixed(1)}" y="74" text-anchor="middle"
              font-size="${pctFontSize}" font-weight="600" style="font-variant-numeric:tabular-nums; fill: var(--mmds-stage-pct-off);">0 %</text>
            <text id="${this._uid}-svg-name-${i}" x="${x.toFixed(1)}" y="99" text-anchor="middle"
              font-size="${nameFontSize}" font-weight="500" style="fill: var(--mmds-stage-name);">${this._esc(labelText)}</text>
          </g>
        `;
      })
      .join('');

    return `
      <svg class="pendant-svg" id="${this._uid}-stage" viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid meet">
        <defs>${defs}</defs>
        <line x1="${railX1.toFixed(1)}" y1="8.5" x2="${railX2.toFixed(1)}" y2="8.5"
          style="stroke: var(--mmds-stage-rail);" stroke-width="3" stroke-linecap="round" />
        <line x1="24" y1="88" x2="${W - 24}" y2="88"
          style="stroke: var(--mmds-stage-floor);" stroke-width="1.5" stroke-linecap="round" />
        ${lamps}
      </svg>
    `;
  }

  _buildTileHtml(key, title, subtitle, isMaster, fullSpan = false) {
    return `
      <div class="dim-tile ${isMaster ? 'master-tile' : ''} ${fullSpan ? 'full-span' : ''}" id="${this._uid}-tile-${key}" data-key="${key}">
        <div class="tile-head">
          <button class="tile-icon-btn" id="${this._uid}-icon-${key}" data-key="${key}" title="Ein / Aus schalten">
            ${isMaster ? this._masterIconSvg() : this._bulbIconSvg()}
          </button>
          <div class="tile-meta">
            <div class="tile-name" id="${this._uid}-name-${key}">${this._esc(title)}</div>
            <div class="tile-sub" id="${this._uid}-sub-${key}">${this._esc(subtitle)}</div>
          </div>
          <div class="tile-pct" id="${this._uid}-pct-${key}">0<span>%</span></div>
        </div>

        <div class="slider-track" id="${this._uid}-track-${key}" data-key="${key}" role="slider" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0">
          <div class="slider-fill" id="${this._uid}-fill-${key}"></div>
          <div class="slider-thumb" id="${this._uid}-thumb-${key}"></div>
        </div>

        <div class="color-row" id="${this._uid}-colors-${key}" data-key="${key}">
          ${COLOR_PRESETS.map((c) => `<button class="color-swatch${c.hex === '#ffffff' ? ' white' : ''}" data-key="${key}" data-color="${c.hex}" data-rgb="${c.rgb.join(',')}" title="${this._esc(c.label)}" style="background:${c.hex}"></button>`).join('')}
        </div>
      </div>
    `;
  }

  _renderSkeleton() {
    const N = this._resolvedEntities.length;
    const isLight = this._isLightMode();
    const autoMeta = this._getAutoMeta(N);
    const accentRgb = this._hexToRgb(this._config.accent_color);
    const masterName = this._config.master_name || autoMeta.masterName || 'Alle';
    const subtitle = this._config.subtitle || autoMeta.subtitle;
    const isList = this._config.layout === 'list' || N <= 1;
    const spanMaster = !isList && N >= 2 && N % 2 === 0;

    const tileCountSub = this._config.master_entity
      ? 'Gruppe · Alle Leuchten'
      : `Steuert alle ${N}`;

    const individualTiles = this._resolvedEntities
      .map((item, i) => this._buildTileHtml(String(i), item.name || item.entity, 'Aus', false, false))
      .join('');

    const presetsHtml = this._config.show_presets
      ? `
        <div class="preset-tabs" id="${this._uid}-presets">
          ${this._config.presets
            .map((p, idx) => `<button class="preset-btn" data-preset-idx="${idx}" data-val="${p.value}">${this._esc(p.label)}</button>`)
            .join('')}
        </div>
      `
      : '';

    this.shadowRoot.innerHTML = `
      <style>
        :host {
          display: block;
          --mmds-bg: var(--ha-card-background, var(--card-background-color, ${isLight ? '#ffffff' : '#18191c'}));
          --mmds-surface: ${isLight ? 'rgba(15, 23, 42, 0.03)' : 'rgba(255, 255, 255, 0.035)'};
          --mmds-surface-hover: ${isLight ? 'rgba(15, 23, 42, 0.065)' : 'rgba(255, 255, 255, 0.075)'};
          --mmds-border: var(--divider-color, ${isLight ? 'rgba(15, 23, 42, 0.08)' : 'rgba(255, 255, 255, 0.08)'});
          --mmds-text: var(--primary-text-color, ${isLight ? '#111827' : '#f3f4f6'});
          --mmds-muted: var(--secondary-text-color, ${isLight ? '#6b7280' : '#9ca3af'});
          --mmds-radius: var(--ha-card-border-radius, 18px);
          --mmds-seg-bg: ${isLight ? 'rgba(15, 23, 42, 0.06)' : 'rgba(0, 0, 0, 0.25)'};
          --mmds-seg-active: ${isLight ? '#ffffff' : 'rgba(255, 255, 255, 0.14)'};
          --mmds-track-off: ${isLight ? 'rgba(15, 23, 42, 0.08)' : 'rgba(0, 0, 0, 0.28)'};
          --mmds-track-border: ${isLight ? 'rgba(15, 23, 42, 0.08)' : 'rgba(255, 255, 255, 0.06)'};
          --mmds-stage-bg: ${isLight ? 'linear-gradient(180deg, #f8fafc 0%, #edf1f6 100%)' : 'linear-gradient(180deg, rgba(0, 0, 0, 0.24) 0%, rgba(255, 255, 255, 0.02) 100%)'};
          --mmds-stage-border: ${isLight ? 'rgba(15, 23, 42, 0.09)' : 'rgba(255, 255, 255, 0.08)'};
          --mmds-stage-rail: ${isLight ? 'rgba(15, 23, 42, 0.26)' : 'rgba(255, 255, 255, 0.22)'};
          --mmds-stage-floor: ${isLight ? 'rgba(15, 23, 42, 0.10)' : 'rgba(255, 255, 255, 0.09)'};
          --mmds-stage-cord: ${isLight ? 'rgba(15, 23, 42, 0.30)' : 'rgba(255, 255, 255, 0.28)'};
          --mmds-stage-lamp-fill: ${isLight ? '#334155' : '#23252b'};
          --mmds-stage-lamp-stroke: ${isLight ? 'rgba(15, 23, 42, 0.38)' : 'rgba(255, 255, 255, 0.22)'};
          --mmds-stage-lamp-rim: ${isLight ? 'rgba(255, 255, 255, 0.35)' : 'rgba(255, 255, 255, 0.18)'};
          --mmds-stage-bulb-off: ${isLight ? '#cbd5e1' : '#3f444e'};
          --mmds-stage-pct-on: ${isLight ? '#111827' : 'rgba(255, 255, 255, 0.90)'};
          --mmds-stage-pct-off: ${isLight ? 'rgba(15, 23, 42, 0.42)' : 'rgba(255, 255, 255, 0.34)'};
          --mmds-stage-name: ${isLight ? 'rgba(15, 23, 42, 0.62)' : 'rgba(255, 255, 255, 0.45)'};
          --mmds-accent: ${this._rgbCss(accentRgb)};
        }

        ha-card {
          background: var(--mmds-bg);
          color: var(--mmds-text);
          border-radius: var(--mmds-radius);
          border: 1px solid var(--mmds-border);
          padding: 20px 24px 16px 24px;
          box-sizing: border-box;
          font-family: var(--paper-font-body1_-_font-family, system-ui, -apple-system, sans-serif);
          overflow: hidden;
          position: relative;
        }

        .ambient-glow {
          position: absolute;
          top: -75px;
          left: -55px;
          width: 300px;
          height: 230px;
          border-radius: 50%;
          background: var(--mmds-accent);
          opacity: 0.10;
          filter: blur(58px);
          pointer-events: none;
          transition: background 0.35s ease, opacity 0.35s ease;
        }

        .top-row {
          position: relative;
          display: flex;
          justify-content: space-between;
          align-items: center;
          gap: 12px;
          flex-wrap: wrap;
        }

        .identity {
          display: flex;
          align-items: center;
          gap: 14px;
        }

        .icon-badge {
          width: 42px;
          height: 42px;
          border-radius: 12px;
          display: flex;
          align-items: center;
          justify-content: center;
          background: var(--mmds-surface);
          border: 1px solid var(--mmds-border);
          color: var(--mmds-muted);
          flex-shrink: 0;
          cursor: pointer;
          transition: all 0.25s ease;
        }

        .title-stack {
          display: flex;
          flex-direction: column;
          gap: 2px;
        }

        .card-title {
          font-size: 1.08rem;
          font-weight: 700;
          letter-spacing: -0.01em;
          color: var(--mmds-text);
        }

        .card-subtitle {
          font-size: 0.78rem;
          color: var(--mmds-muted);
        }

        .controls {
          display: flex;
          align-items: center;
          gap: 8px;
          flex-wrap: wrap;
        }

        .preset-tabs {
          display: inline-flex;
          background: var(--mmds-seg-bg);
          border: 1px solid var(--mmds-border);
          border-radius: 11px;
          padding: 3px;
          gap: 2px;
        }

        .preset-btn {
          appearance: none;
          border: none;
          background: transparent;
          color: var(--mmds-muted);
          font-size: 0.77rem;
          font-weight: 600;
          padding: 5px 11px;
          border-radius: 8px;
          cursor: pointer;
          font-variant-numeric: tabular-nums;
          transition: all 0.2s ease;
        }

        .preset-btn:hover {
          color: var(--mmds-text);
          background: var(--mmds-surface-hover);
        }

        .preset-btn.active {
          background: var(--mmds-seg-active);
          color: var(--mmds-text);
          box-shadow: 0 2px 6px rgba(0, 0, 0, 0.18);
        }

        .gear-btn {
          appearance: none;
          border: 1px solid var(--mmds-border);
          background: var(--mmds-seg-bg);
          color: var(--mmds-muted);
          width: 32px;
          height: 32px;
          border-radius: 10px;
          display: inline-flex;
          align-items: center;
          justify-content: center;
          cursor: pointer;
          transition: all 0.2s ease;
        }

        .gear-btn:hover,
        .gear-btn.active {
          color: var(--mmds-text);
          background: var(--mmds-surface-hover);
          border-color: var(--mmds-accent);
        }

        .hero-row {
          position: relative;
          display: flex;
          justify-content: space-between;
          align-items: center;
          gap: 16px;
          margin-top: 16px;
          flex-wrap: wrap;
        }

        .current-block {
          display: flex;
          align-items: center;
          gap: 14px;
          flex-wrap: wrap;
        }

        .current-pct {
          font-size: 2.6rem;
          font-weight: 700;
          line-height: 1;
          letter-spacing: -0.03em;
          font-variant-numeric: tabular-nums;
          color: var(--mmds-accent);
          transition: color 0.3s ease;
        }

        .current-unit {
          font-size: 1.25rem;
          font-weight: 500;
          color: var(--mmds-muted);
          margin-left: 3px;
        }

        .status-pill {
          display: inline-flex;
          align-items: center;
          gap: 7px;
          padding: 5px 12px;
          border-radius: 999px;
          background: var(--mmds-surface);
          border: 1px solid var(--mmds-border);
          font-size: 0.78rem;
          font-weight: 600;
          color: var(--mmds-text);
        }

        .status-dot {
          width: 7px;
          height: 7px;
          border-radius: 50%;
          background: #6b7280;
          transition: background 0.25s ease, box-shadow 0.25s ease;
        }

        .kpi-cards {
          display: flex;
          align-items: stretch;
          gap: 10px;
          flex-wrap: wrap;
        }

        .kpi-box {
          min-width: 108px;
          background: var(--mmds-surface);
          border: 1px solid var(--mmds-border);
          border-radius: 12px;
          padding: 9px 13px;
          display: flex;
          flex-direction: column;
          gap: 3px;
        }

        .kpi-head {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 10px;
          font-size: 0.72rem;
          color: var(--mmds-muted);
        }

        .kpi-dot {
          width: 7px;
          height: 7px;
          border-radius: 50%;
          flex-shrink: 0;
        }

        .kpi-val {
          font-size: 1.04rem;
          font-weight: 700;
          color: var(--mmds-text);
          font-variant-numeric: tabular-nums;
        }

        .kpi-sub {
          font-size: 0.69rem;
          color: var(--mmds-muted);
          white-space: nowrap;
          overflow: hidden;
          text-overflow: ellipsis;
          max-width: 118px;
        }

        .pendant-stage {
          position: relative;
          margin-top: 14px;
          background: var(--mmds-stage-bg);
          border: 1px solid var(--mmds-stage-border);
          border-radius: 14px;
          padding: 4px 10px 6px 10px;
          overflow: hidden;
        }

        .pendant-svg {
          width: 100%;
          height: auto;
          max-height: 110px;
          display: block;
        }

        .dim-grid {
          position: relative;
          margin-top: 14px;
          display: grid;
          grid-template-columns: ${isList ? '1fr' : 'repeat(2, minmax(0, 1fr))'};
          gap: 10px;
        }

        .dim-tile.full-span {
          grid-column: 1 / -1;
        }

        @media (max-width: 560px) {
          .dim-grid {
            grid-template-columns: 1fr;
          }
          .dim-tile.full-span {
            grid-column: auto;
          }
          ha-card {
            padding: 16px 16px 14px 16px;
          }
        }

        .dim-tile {
          background: var(--mmds-surface);
          border: 1px solid var(--mmds-border);
          border-radius: 14px;
          padding: 13px 14px;
          display: flex;
          flex-direction: column;
          gap: 12px;
          transition: border-color 0.2s ease, background 0.2s ease;
        }

        .dim-tile:hover {
          background: var(--mmds-surface-hover);
        }

        .dim-tile.unavailable {
          opacity: 0.52;
        }

        .color-row {
          display: none;
          align-items: center;
          gap: 6px;
          flex-wrap: wrap;
        }

        .dim-tile.color-open .color-row {
          display: flex;
        }

        .color-swatch {
          appearance: none;
          width: 20px;
          height: 20px;
          border-radius: 50%;
          border: 2px solid transparent;
          padding: 0;
          cursor: pointer;
          flex-shrink: 0;
          transition: transform 0.15s ease, border-color 0.15s ease;
        }

        .color-swatch:hover {
          transform: scale(1.12);
        }

        .color-swatch.active {
          border-color: var(--mmds-text);
          box-shadow: 0 0 0 2px var(--mmds-surface);
        }

        .color-swatch.white {
          border-color: var(--mmds-border);
        }

        .color-swatch.white.active {
          border-color: var(--mmds-text);
        }

        .tile-head {
          display: flex;
          align-items: center;
          gap: 12px;
        }

        .tile-icon-btn {
          appearance: none;
          width: 38px;
          height: 38px;
          border-radius: 50%;
          border: 1px solid var(--mmds-border);
          background: var(--mmds-surface);
          color: var(--mmds-muted);
          display: inline-flex;
          align-items: center;
          justify-content: center;
          cursor: pointer;
          flex-shrink: 0;
          transition: all 0.22s ease;
        }

        .tile-icon-btn:hover {
          transform: scale(1.05);
        }

        .tile-meta {
          display: flex;
          flex-direction: column;
          gap: 1px;
          min-width: 0;
          flex: 1;
        }

        .tile-name {
          font-size: 0.92rem;
          font-weight: 600;
          color: var(--mmds-text);
          white-space: nowrap;
          overflow: hidden;
          text-overflow: ellipsis;
        }

        .tile-sub {
          font-size: 0.74rem;
          color: var(--mmds-muted);
        }

        .tile-pct {
          font-size: 1.15rem;
          font-weight: 700;
          color: var(--mmds-text);
          font-variant-numeric: tabular-nums;
          line-height: 1;
        }

        .tile-pct span {
          font-size: 0.74rem;
          font-weight: 500;
          color: var(--mmds-muted);
          margin-left: 2px;
        }

        .slider-track {
          position: relative;
          width: 100%;
          height: 38px;
          border-radius: 11px;
          background: var(--mmds-track-off);
          border: 1px solid var(--mmds-track-border);
          overflow: hidden;
          cursor: pointer;
          touch-action: none;
          user-select: none;
          box-sizing: border-box;
        }

        .slider-fill {
          position: absolute;
          top: 0;
          bottom: 0;
          left: 0;
          width: 0%;
          pointer-events: none;
          transition: width 0.14s ease-out;
        }

        .slider-track.dragging .slider-fill,
        .slider-track.dragging .slider-thumb {
          transition: none;
        }

        .slider-thumb {
          position: absolute;
          top: 50%;
          left: 0%;
          width: 4px;
          height: 18px;
          border-radius: 999px;
          background: rgba(255, 255, 255, 0.94);
          box-shadow: 0 0 8px rgba(0, 0, 0, 0.5);
          transform: translate(-50%, -50%);
          pointer-events: none;
          opacity: 0;
          transition: left 0.14s ease-out, opacity 0.16s ease, height 0.16s ease;
        }

        .slider-track:hover .slider-thumb,
        .slider-track.dragging .slider-thumb {
          height: 24px;
        }

        .footer-bar {
          position: relative;
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 10px;
          margin-top: 12px;
          padding-top: 11px;
          border-top: 1px solid var(--mmds-border);
          font-size: 0.72rem;
          color: var(--mmds-muted);
          flex-wrap: wrap;
        }

        .sync-btn {
          appearance: none;
          display: inline-flex;
          align-items: center;
          gap: 6px;
          padding: 4px 11px;
          border-radius: 999px;
          background: var(--mmds-surface);
          border: 1px solid var(--mmds-border);
          color: var(--mmds-text);
          font-size: 0.73rem;
          font-weight: 600;
          cursor: pointer;
          transition: all 0.2s ease;
        }

        .sync-btn:hover {
          background: var(--mmds-surface-hover);
          border-color: var(--mmds-accent);
        }

        .sync-btn.is-synced {
          color: var(--mmds-muted);
          cursor: default;
          border-color: var(--mmds-border);
        }

        .settings-panel {
          display: none;
          position: relative;
          margin-top: 12px;
          padding: 13px;
          border-radius: 12px;
          background: var(--mmds-surface);
          border: 1px solid var(--mmds-border);
        }

        .settings-panel.open {
          display: block;
        }

        .settings-title {
          font-size: 0.82rem;
          font-weight: 600;
          margin-bottom: 10px;
        }

        .settings-grid {
          display: grid;
          grid-template-columns: repeat(auto-fit, minmax(195px, 1fr));
          gap: 10px;
          align-items: center;
        }

        .s-item {
          display: flex;
          align-items: center;
          gap: 8px;
          font-size: 0.78rem;
          color: var(--mmds-muted);
        }

        .swatches {
          display: inline-flex;
          align-items: center;
          gap: 6px;
        }

        .swatch-btn {
          width: 20px;
          height: 20px;
          border-radius: 50%;
          border: 2px solid rgba(255, 255, 255, 0.2);
          cursor: pointer;
          padding: 0;
        }

        .settings-actions {
          display: flex;
          gap: 8px;
          margin-top: 12px;
          flex-wrap: wrap;
        }

        .mini-btn {
          background: var(--mmds-surface-hover);
          border: 1px solid var(--mmds-border);
          color: var(--mmds-text);
          border-radius: 8px;
          padding: 5px 11px;
          font-size: 0.76rem;
          font-weight: 600;
          cursor: pointer;
        }

        .mini-btn.primary {
          background: var(--primary-color, #3b82f6);
          border-color: transparent;
          color: #fff;
        }
      </style>

      <ha-card>
        <div class="ambient-glow" id="${this._uid}-ambient"></div>

        <div class="top-row">
          <div class="identity">
            <button class="icon-badge" id="${this._uid}-header-badge" title="Alle ein- / ausschalten">
              ${this._masterIconSvg()}
            </button>
            <div class="title-stack">
              <span class="card-title" id="${this._uid}-title">${this._esc(this._config.title)}</span>
              <span class="card-subtitle" id="${this._uid}-subtitle">${this._esc(subtitle)}</span>
            </div>
          </div>

          <div class="controls">
            ${presetsHtml}
            <button class="gear-btn" id="${this._uid}-gear" title="Farbe, Layout & YAML anpassen">
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <circle cx="12" cy="12" r="3"></circle>
                <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"></path>
              </svg>
            </button>
          </div>
        </div>

        <div class="hero-row">
          <div class="current-block">
            <div class="current-pct" id="${this._uid}-hero-pct">0<span class="current-unit">%</span></div>
            <div class="status-pill">
              <span class="status-dot" id="${this._uid}-status-dot"></span>
              <span id="${this._uid}-status-text">Alle aus</span>
            </div>
          </div>

          <div class="kpi-cards" id="${this._uid}-kpis">
            <div class="kpi-box">
              <div class="kpi-head">
                <span>Aktiv</span>
                <span class="kpi-dot" id="${this._uid}-kpi-dot-on"></span>
              </div>
              <div class="kpi-val" id="${this._uid}-kpi-on">0 / ${N}</div>
              <div class="kpi-sub">Leuchten an</div>
            </div>
            <div class="kpi-box">
              <div class="kpi-head">
                <span id="${this._uid}-kpi-lbl-max">Hellste</span>
                <span class="kpi-dot" id="${this._uid}-kpi-dot-max"></span>
              </div>
              <div class="kpi-val" id="${this._uid}-kpi-max">0 %</div>
              <div class="kpi-sub" id="${this._uid}-kpi-max-sub">–</div>
            </div>
            <div class="kpi-box">
              <div class="kpi-head">
                <span id="${this._uid}-kpi-lbl-min">Dunkelste</span>
                <span class="kpi-dot" id="${this._uid}-kpi-dot-min"></span>
              </div>
              <div class="kpi-val" id="${this._uid}-kpi-min">0 %</div>
              <div class="kpi-sub" id="${this._uid}-kpi-min-sub">–</div>
            </div>
          </div>
        </div>

        ${this._config.show_visual ? `<div class="pendant-stage">${this._buildPendantStageSvg()}</div>` : ''}

        <div class="dim-grid" id="${this._uid}-grid">
          ${N > 1 ? this._buildTileHtml('master', masterName, tileCountSub, true, spanMaster) : ''}
          ${individualTiles}
        </div>

        <div class="footer-bar">
          <span>Symbol oder Leuchte tippen: Ein/Aus · Balken ziehen: Dimmen</span>
          ${N > 1 ? `<button class="sync-btn is-synced" id="${this._uid}-sync-btn">✓ Alle synchron</button>` : ''}
        </div>

        <div class="settings-panel" id="${this._uid}-settings"></div>
      </ha-card>
    `;

    this._bindEvents();
    if (this._settingsOpen) this._renderSettingsPanel();
  }

  _bindEvents() {
    this.shadowRoot.getElementById(`${this._uid}-header-badge`)?.addEventListener('click', () => {
      this._toggleTarget('master');
    });

    this.shadowRoot.getElementById(`${this._uid}-gear`)?.addEventListener('click', () => {
      this._settingsOpen = !this._settingsOpen;
      this.shadowRoot.getElementById(`${this._uid}-gear`).classList.toggle('active', this._settingsOpen);
      this.shadowRoot.getElementById(`${this._uid}-settings`).classList.toggle('open', this._settingsOpen);
      if (this._settingsOpen) this._renderSettingsPanel();
    });

    this.shadowRoot.querySelectorAll('.preset-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const val = Number(btn.getAttribute('data-val'));
        const targets = this._getTargetIds('master');
        const now = Date.now();
        this._dragState['master'] = { active: false, pct: val, commitTs: now };
        this._resolvedEntities.forEach((_, i) => {
          this._dragState[String(i)] = { active: false, pct: val, commitTs: now };
        });
        this._sendBrightness(targets, val);
        this._updateState();
      });
    });

    this.shadowRoot.querySelectorAll('.tile-icon-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        this._toggleTarget(btn.getAttribute('data-key'));
      });
    });

    this.shadowRoot.querySelectorAll('.tile-head').forEach((head) => {
      head.addEventListener('click', (ev) => {
        if (ev.target.closest('.tile-icon-btn')) return;
        const tile = head.closest('.dim-tile');
        if (!tile) return;
        const wasOpen = tile.classList.contains('color-open');
        this.shadowRoot.querySelectorAll('.dim-tile.color-open').forEach((t) => t.classList.remove('color-open'));
        if (!wasOpen) tile.classList.add('color-open');
      });
    });

    this.shadowRoot.querySelectorAll('.color-swatch').forEach((sw) => {
      sw.addEventListener('click', () => {
        const key = sw.getAttribute('data-key');
        const rgb = sw.getAttribute('data-rgb').split(',').map((n) => Number(n));
        this._sendColor(this._getTargetIds(key), rgb);
        const tile = sw.closest('.dim-tile');
        if (tile) tile.classList.remove('color-open');
      });
    });

    this.shadowRoot.querySelectorAll('.svg-lamp').forEach((lamp) => {
      lamp.addEventListener('click', () => {
        this._toggleTarget(lamp.getAttribute('data-key'));
      });
    });

    this.shadowRoot.getElementById(`${this._uid}-sync-btn`)?.addEventListener('click', () => {
      const btn = this.shadowRoot.getElementById(`${this._uid}-sync-btn`);
      if (!btn || btn.classList.contains('is-synced')) return;
      const infos = this._getEffectiveLightInfos();
      const master = this._getMasterInfo(infos);
      const now = Date.now();
      this._resolvedEntities.forEach((_, i) => {
        this._dragState[String(i)] = { active: false, pct: master.pct, commitTs: now };
      });
      this._sendBrightness(this._resolvedEntities.map((e) => e.entity), master.pct);
      this._updateState();
    });

    this.shadowRoot.querySelectorAll('.slider-track').forEach((track) => {
      const key = track.getAttribute('data-key');
      let activePointer = null;

      const pctFromEvent = (e) => {
        const rect = track.getBoundingClientRect();
        const raw = ((e.clientX - rect.left) / Math.max(1, rect.width)) * 100;
        if (raw <= 2.5) return 0;
        if (raw >= 97.5) return 100;
        return Math.round(raw);
      };

      const previewDrag = (pct) => {
        const accentRgb = this._hexToRgb(this._config.accent_color);
        let rgb = accentRgb;
        if (key !== 'master') {
          const item = this._resolvedEntities[Number(key)];
          rgb = this._getLightInfo(item.entity, item.name).rgb;
        }
        this._applyTileVisual(key, pct, pct > 0, false, rgb);

        if (key === 'master') {
          this._updateHeroVisual(pct, pct > 0, rgb);
          this._resolvedEntities.forEach((_, i) => {
            this._updateSvgLamp(i, pct, pct > 0, rgb);
          });
        } else {
          if (this._resolvedEntities.length === 1) {
            this._updateHeroVisual(pct, pct > 0, rgb);
          }
          this._updateSvgLamp(Number(key), pct, pct > 0, rgb);
        }
      };

      track.addEventListener('pointerdown', (e) => {
        if (e.pointerType === 'mouse' && e.button !== 0) return;
        if (track.dataset.unavailable === 'true') return;
        e.preventDefault();
        activePointer = e.pointerId;
        try {
          track.setPointerCapture(e.pointerId);
        } catch (_) {}

        const pct = pctFromEvent(e);
        this._dragState[key] = { active: true, pct, lastSend: 0, commitTs: 0 };
        track.classList.add('dragging');
        previewDrag(pct);
      });

      track.addEventListener('pointermove', (e) => {
        if (activePointer !== e.pointerId) return;
        const st = this._dragState[key];
        if (!st || !st.active) return;

        const pct = pctFromEvent(e);
        if (pct === st.pct) return;
        st.pct = pct;
        previewDrag(pct);

        if (this._config.live_update && Date.now() - st.lastSend > 220) {
          st.lastSend = Date.now();
          this._sendBrightness(this._getTargetIds(key), pct);
        }
      });

      const finish = (e) => {
        if (activePointer !== e.pointerId) return;
        activePointer = null;
        try {
          track.releasePointerCapture(e.pointerId);
        } catch (_) {}
        track.classList.remove('dragging');

        const st = this._dragState[key];
        if (!st) return;
        const finalPct = st.pct;
        st.active = false;
        st.commitTs = Date.now();

        this._sendBrightness(this._getTargetIds(key), finalPct);
        this._updateState();
      };

      track.addEventListener('pointerup', finish);
      track.addEventListener('pointercancel', finish);
    });
  }

  _updateHeroVisual(masterPct, anyOn, rgb) {
    const isLight = this._isLightMode();
    const heroPctEl = this.shadowRoot.getElementById(`${this._uid}-hero-pct`);
    const badgeEl = this.shadowRoot.getElementById(`${this._uid}-header-badge`);
    const ambientEl = this.shadowRoot.getElementById(`${this._uid}-ambient`);

    heroPctEl.innerHTML = `${masterPct}<span class="current-unit">%</span>`;
    if (anyOn && masterPct > 0) {
      const lum = (0.299 * rgb.r + 0.587 * rgb.g + 0.114 * rgb.b) / 255;
      const heroRgb = isLight
        ? (lum > 0.55 ? this._darkenRgb(rgb, 0.72) : rgb)
        : this._mixWithWhite(rgb, 0.14);
      const brightCss = this._rgbCss(heroRgb);

      heroPctEl.style.color = brightCss;
      badgeEl.style.color = brightCss;
      badgeEl.style.borderColor = this._rgbCss(rgb, isLight ? 0.55 : 0.5);
      badgeEl.style.background = this._rgbCss(rgb, 0.14);
      ambientEl.style.background = this._rgbCss(rgb);
      ambientEl.style.opacity = ((isLight ? 0.04 : 0.06) + (masterPct / 100) * 0.12).toFixed(3);
    } else {
      heroPctEl.style.color = 'var(--mmds-muted)';
      badgeEl.style.color = 'var(--mmds-muted)';
      badgeEl.style.borderColor = 'var(--mmds-border)';
      badgeEl.style.background = 'var(--mmds-surface)';
      ambientEl.style.opacity = '0';
    }
  }

  _applyTileVisual(key, pct, on, unavailable, rgb, customSub) {
    const tile = this.shadowRoot.getElementById(`${this._uid}-tile-${key}`);
    const iconBtn = this.shadowRoot.getElementById(`${this._uid}-icon-${key}`);
    const subEl = this.shadowRoot.getElementById(`${this._uid}-sub-${key}`);
    const pctEl = this.shadowRoot.getElementById(`${this._uid}-pct-${key}`);
    const track = this.shadowRoot.getElementById(`${this._uid}-track-${key}`);
    const fill = this.shadowRoot.getElementById(`${this._uid}-fill-${key}`);
    const thumb = this.shadowRoot.getElementById(`${this._uid}-thumb-${key}`);

    if (!tile || !fill || !track) return;

    tile.classList.toggle('unavailable', Boolean(unavailable));
    track.dataset.unavailable = unavailable ? 'true' : 'false';
    track.setAttribute('aria-valuenow', String(pct));

    pctEl.innerHTML = unavailable ? `–<span></span>` : `${pct}<span>%</span>`;
    if (customSub !== undefined) subEl.textContent = customSub;

    if (on && pct > 0 && !unavailable) {
      const bright = this._mixWithWhite(rgb, 0.22);
      iconBtn.style.color = this._rgbCss(bright);
      iconBtn.style.background = this._rgbCss(rgb, 0.18);
      iconBtn.style.borderColor = this._rgbCss(rgb, 0.45);
      iconBtn.style.boxShadow = `0 0 14px ${this._rgbCss(rgb, 0.28)}`;

      track.style.background = this._rgbCss(rgb, 0.16);
      track.style.borderColor = this._rgbCss(rgb, 0.25);

      fill.style.width = `${pct}%`;
      fill.style.background = `linear-gradient(90deg, ${this._rgbCss(rgb, 0.88)} 0%, ${this._rgbCss(bright, 0.98)} 100%)`;
      fill.style.boxShadow = pct >= 4 ? `0 0 16px ${this._rgbCss(rgb, 0.30)}` : 'none';

      const thumbPos = Math.max(2, Math.min(98, pct));
      thumb.style.left = `${thumbPos}%`;
      thumb.style.opacity = pct >= 1 ? '0.94' : '0';
    } else {
      iconBtn.style.color = 'var(--mmds-muted)';
      iconBtn.style.background = 'var(--mmds-surface)';
      iconBtn.style.borderColor = 'var(--mmds-border)';
      iconBtn.style.boxShadow = 'none';

      track.style.background = 'var(--mmds-track-off)';
      track.style.borderColor = 'var(--mmds-track-border)';

      fill.style.width = '0%';
      fill.style.boxShadow = 'none';
      thumb.style.opacity = '0';
    }
  }

  _updateSvgLamp(idx, pct, on, rgb) {
    if (!this._config.show_visual) return;
    const isLight = this._isLightMode();
    const core = this._mixWithWhite(rgb, isLight ? 0.24 : 0.55);
    const colCss = this._rgbCss(rgb);
    const coreCss = this._rgbCss(core);

    const topStop = this.shadowRoot.getElementById(`${this._uid}-cone-top-${idx}`);
    const midStop = this.shadowRoot.getElementById(`${this._uid}-cone-mid-${idx}`);
    const botStop = this.shadowRoot.getElementById(`${this._uid}-cone-bot-${idx}`);
    const gCore = this.shadowRoot.getElementById(`${this._uid}-glow-core-${idx}`);
    const gMid = this.shadowRoot.getElementById(`${this._uid}-glow-mid-${idx}`);
    const gOut = this.shadowRoot.getElementById(`${this._uid}-glow-out-${idx}`);

    if (topStop) {
      topStop.setAttribute('stop-color', colCss);
      topStop.setAttribute('stop-opacity', isLight ? '0.50' : '0.58');
    }
    if (midStop) {
      midStop.setAttribute('stop-color', colCss);
      midStop.setAttribute('stop-opacity', isLight ? '0.20' : '0.16');
    }
    if (botStop) botStop.setAttribute('stop-color', colCss);
    if (gCore) gCore.setAttribute('stop-color', coreCss);
    if (gMid) gMid.setAttribute('stop-color', colCss);
    if (gOut) gOut.setAttribute('stop-color', colCss);

    const cone = this.shadowRoot.getElementById(`${this._uid}-cone-${idx}`);
    const spot = this.shadowRoot.getElementById(`${this._uid}-spot-${idx}`);
    const halo = this.shadowRoot.getElementById(`${this._uid}-halo-${idx}`);
    const bulb = this.shadowRoot.getElementById(`${this._uid}-bulb-${idx}`);
    const label = this.shadowRoot.getElementById(`${this._uid}-svg-pct-${idx}`);

    const ratio = on && pct > 0 ? pct / 100 : 0;
    if (cone) cone.setAttribute('opacity', (ratio > 0 ? (isLight ? 0.22 : 0.14) + ratio * 0.78 : 0).toFixed(3));
    if (spot) {
      spot.setAttribute('fill', colCss);
      spot.setAttribute('opacity', (ratio * (isLight ? 0.34 : 0.44)).toFixed(3));
    }
    if (halo) halo.setAttribute('opacity', (ratio > 0 ? (isLight ? 0.16 : 0.22) + ratio * 0.78 : 0).toFixed(3));
    if (bulb) {
      bulb.style.fill = ratio > 0 ? coreCss : 'var(--mmds-stage-bulb-off)';
      bulb.style.stroke = isLight && ratio > 0 ? this._rgbCss(rgb, 0.55) : 'none';
      bulb.style.strokeWidth = isLight && ratio > 0 ? '0.9' : '0';
    }
    if (label) {
      label.textContent = ratio > 0 ? `${pct} %` : 'Aus';
      label.style.fill = ratio > 0 ? 'var(--mmds-stage-pct-on)' : 'var(--mmds-stage-pct-off)';
    }
  }

  _updateState() {
    if (!this._hass) return;

    const lightInfos = this._getEffectiveLightInfos();
    const N = lightInfos.length;
    const singleMode = N === 1;
    const autoMeta = this._getAutoMeta(N);
    const masterInfo = this._getMasterInfo(lightInfos);
    const accentRgb = this._hexToRgb(this._config.accent_color);

    const titleEl = this.shadowRoot.getElementById(`${this._uid}-title`);
    const subEl = this.shadowRoot.getElementById(`${this._uid}-subtitle`);
    if (titleEl) titleEl.textContent = this._config.title;
    if (subEl) subEl.textContent = this._config.subtitle || autoMeta.subtitle;

    const validLights = lightInfos.filter((l) => !l.unavailable);
    const activeLights = validLights.filter((l) => l.on);
    const activeCount = activeLights.length;

    if (!this._dragState['master']?.active && !(singleMode && this._dragState['0']?.active)) {
      this._updateHeroVisual(masterInfo.pct, activeCount > 0 || masterInfo.on, accentRgb);
    }

    const statusDot = this.shadowRoot.getElementById(`${this._uid}-status-dot`);
    const statusText = this.shadowRoot.getElementById(`${this._uid}-status-text`);
    if (activeCount > 0) {
      statusDot.style.background = this._rgbCss(accentRgb);
      statusDot.style.boxShadow = `0 0 8px ${this._rgbCss(accentRgb, 0.8)}`;
      const level = masterInfo.pct >= 80 ? 'Hell' : masterInfo.pct >= 30 ? 'Mittel' : 'Gedimmt';
      statusText.textContent = singleMode
        ? `Eingeschaltet · ${level}`
        : `${activeCount} von ${N} an · ${level}`;
    } else {
      statusDot.style.background = '#6b7280';
      statusDot.style.boxShadow = 'none';
      statusText.textContent = singleMode ? 'Ausgeschaltet' : 'Alle ausgeschaltet';
    }

    const kpiOn = this.shadowRoot.getElementById(`${this._uid}-kpi-on`);
    const kpiDotOn = this.shadowRoot.getElementById(`${this._uid}-kpi-dot-on`);
    const kpiLblMax = this.shadowRoot.getElementById(`${this._uid}-kpi-lbl-max`);
    const kpiMax = this.shadowRoot.getElementById(`${this._uid}-kpi-max`);
    const kpiMaxSub = this.shadowRoot.getElementById(`${this._uid}-kpi-max-sub`);
    const kpiDotMax = this.shadowRoot.getElementById(`${this._uid}-kpi-dot-max`);
    const kpiLblMin = this.shadowRoot.getElementById(`${this._uid}-kpi-lbl-min`);
    const kpiMin = this.shadowRoot.getElementById(`${this._uid}-kpi-min`);
    const kpiMinSub = this.shadowRoot.getElementById(`${this._uid}-kpi-min-sub`);
    const kpiDotMin = this.shadowRoot.getElementById(`${this._uid}-kpi-dot-min`);

    kpiOn.textContent = `${activeCount} / ${N}`;
    kpiDotOn.style.background = activeCount > 0 ? this._rgbCss(accentRgb) : '#6b7280';

    if (singleMode && validLights.length === 1) {
      const s = validLights[0];
      kpiLblMax.textContent = 'Helligkeit';
      kpiMax.textContent = `${s.pct} %`;
      kpiMaxSub.textContent = s.on ? 'Aktiv' : 'Aus';
      kpiDotMax.style.background = s.on ? this._rgbCss(s.rgb) : '#6b7280';

      kpiLblMin.textContent = 'Farbtemp.';
      kpiMin.textContent = s.kelvin ? `${s.kelvin} K` : '–';
      kpiMinSub.textContent = 'Einzelleuchte';
      kpiDotMin.style.background = s.on ? this._rgbCss(accentRgb) : '#6b7280';
    } else {
      const maxLight = validLights.length > 0
        ? validLights.reduce((a, b) => (b.pct > a.pct ? b : a))
        : null;
      const minLight = validLights.length > 0
        ? validLights.reduce((a, b) => (b.pct < a.pct ? b : a))
        : null;

      kpiLblMax.textContent = 'Hellste';
      if (maxLight) {
        kpiMax.textContent = `${maxLight.pct} %`;
        kpiMaxSub.textContent = maxLight.name;
        kpiDotMax.style.background = maxLight.on ? this._rgbCss(maxLight.rgb) : '#6b7280';
      } else {
        kpiMax.textContent = '–';
        kpiMaxSub.textContent = '–';
      }

      kpiLblMin.textContent = 'Dunkelste';
      if (minLight) {
        kpiMin.textContent = `${minLight.pct} %`;
        kpiMinSub.textContent = minLight.name;
        kpiDotMin.style.background = minLight.on ? this._rgbCss(minLight.rgb) : '#6b7280';
      } else {
        kpiMin.textContent = '–';
        kpiMinSub.textContent = '–';
      }
    }

    this.shadowRoot.querySelectorAll('.preset-btn').forEach((btn) => {
      const val = Number(btn.getAttribute('data-val'));
      const match = Math.abs(masterInfo.pct - val) <= 1 && (val === 0 ? activeCount === 0 : true);
      btn.classList.toggle('active', match);
    });

    if (!singleMode && !this._dragState['master']?.active) {
      const masterSub = masterInfo.unavailable
        ? 'Nicht verfügbar'
        : this._config.master_entity
          ? (masterInfo.on ? `Gruppe · ${activeCount}/${N} an` : 'Gruppe · Aus')
          : (masterInfo.on ? `Durchschnitt · ${activeCount}/${N} an` : 'Alle aus');

      this._applyTileVisual('master', masterInfo.pct, masterInfo.on || activeCount > 0, masterInfo.unavailable, accentRgb, masterSub);
    }

    lightInfos.forEach((info, i) => {
      const key = String(i);
      const nameEl = this.shadowRoot.getElementById(`${this._uid}-name-${key}`);
      if (nameEl) nameEl.textContent = info.name;

      const svgNameEl = this.shadowRoot.getElementById(`${this._uid}-svg-name-${key}`);
      if (svgNameEl) svgNameEl.textContent = info.name;

      if (!this._dragState[key]?.active) {
        const subText = info.unavailable
          ? 'Nicht verfügbar'
          : info.on
            ? (info.kelvin ? `Ein · ${info.kelvin} K` : 'Ein')
            : 'Aus';
        this._applyTileVisual(key, info.pct, info.on, info.unavailable, info.rgb, subText);
        this._updateSvgLamp(i, info.pct, info.on, info.rgb);
      }
    });

    const markSwatches = (key, rgb) => {
      const row = this.shadowRoot.getElementById(`${this._uid}-colors-${key}`);
      if (!row) return;
      row.querySelectorAll('.color-swatch').forEach((sw) => {
        const srgb = sw.getAttribute('data-rgb').split(',').map(Number);
        const match = Array.isArray(rgb) && rgb.length === 3 &&
          Math.abs(srgb[0] - rgb[0]) <= 12 &&
          Math.abs(srgb[1] - rgb[1]) <= 12 &&
          Math.abs(srgb[2] - rgb[2]) <= 12;
        sw.classList.toggle('active', match);
      });
    };
    markSwatches('master', accentRgb);
    lightInfos.forEach((info, i) => markSwatches(String(i), info.rgb));

    const syncBtn = this.shadowRoot.getElementById(`${this._uid}-sync-btn`);
    if (syncBtn) {
      const allEqual = validLights.length <= 1 || validLights.every((l) => Math.abs(l.pct - validLights[0].pct) <= 1);
      syncBtn.classList.toggle('is-synced', allEqual);
      syncBtn.textContent = allEqual ? '✓ Alle synchron' : `Alle angleichen (${masterInfo.pct} %)`;
    }
  }

  _renderSettingsPanel() {
    const panel = this.shadowRoot.getElementById(`${this._uid}-settings`);
    if (!panel) return;

    panel.innerHTML = `
      <div class="settings-title">Design & Schnellkonfiguration (Live-Vorschau)</div>
      <div class="settings-grid">
        <div class="s-item">
          <span>Akzentfarbe:</span>
          <input type="color" id="${this._uid}-s-color" value="${this._esc(this._config.accent_color)}" />
          <div class="swatches">
            ${ACCENT_SWATCHES.map((c) => `<button class="swatch-btn" data-swatch="${c}" style="background:${c};" title="${c}"></button>`).join('')}
          </div>
        </div>
        <div class="s-item">
          <label><input type="checkbox" id="${this._uid}-s-visual" ${this._config.show_visual ? 'checked' : ''} /> SVG-Leuchtenvorschau</label>
        </div>
        <div class="s-item">
          <label><input type="checkbox" id="${this._uid}-s-lightcol" ${this._config.use_light_color ? 'checked' : ''} /> Lampen-RGB-Farbe nutzen</label>
        </div>
        <div class="s-item">
          <label><input type="checkbox" id="${this._uid}-s-list" ${this._config.layout === 'list' ? 'checked' : ''} /> Listen-Ansicht (statt Grid)</label>
        </div>
      </div>
      <div class="settings-actions">
        <button class="mini-btn primary" id="${this._uid}-s-copy">YAML für Dashboard kopieren</button>
      </div>
    `;

    panel.querySelector(`#${this._uid}-s-color`).addEventListener('input', (e) => {
      this._config.accent_color = e.target.value;
      this._updateState();
    });

    panel.querySelectorAll('[data-swatch]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const c = btn.getAttribute('data-swatch');
        this._config.accent_color = c;
        panel.querySelector(`#${this._uid}-s-color`).value = c;
        this._updateState();
      });
    });

    panel.querySelector(`#${this._uid}-s-visual`).addEventListener('change', (e) => {
      this._config.show_visual = e.target.checked;
      this._structKey = '';
      this._syncStructureIfNeeded();
      this._updateState();
    });

    panel.querySelector(`#${this._uid}-s-lightcol`).addEventListener('change', (e) => {
      this._config.use_light_color = e.target.checked;
      this._updateState();
    });

    panel.querySelector(`#${this._uid}-s-list`).addEventListener('change', (e) => {
      this._config.layout = e.target.checked ? 'list' : 'grid';
      this._structKey = '';
      this._syncStructureIfNeeded();
      this._updateState();
    });

    panel.querySelector(`#${this._uid}-s-copy`).addEventListener('click', async (e) => {
      const yaml = this._generateYaml();
      const btn = e.target;
      try {
        await navigator.clipboard.writeText(yaml);
        btn.textContent = 'Kopiert!';
        setTimeout(() => { btn.textContent = 'YAML für Dashboard kopieren'; }, 2000);
      } catch {
        const ta = document.createElement('textarea');
        ta.value = yaml;
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
        btn.textContent = 'Kopiert!';
        setTimeout(() => { btn.textContent = 'YAML für Dashboard kopieren'; }, 2000);
      }
    });
  }

  _generateYaml() {
    const entitiesBlock = this._config.entities.length > 0
      ? `entities:\n${this._config.entities.map((e) => `  - entity: ${e.entity}\n    name: "${e.name || ''}"`).join('\n')}`
      : `# entities leer = Leuchten werden automatisch aus master_entity erkannt`;

    const presetsYaml = this._config.presets
      .map((p) => `  - label: "${p.label}"\n    value: ${p.value}`)
      .join('\n');

    return `type: custom:modern-mehrfach-dimm-farb-schalter
title: "${this._config.title}"
subtitle: "${this._config.subtitle}"
master_entity: "${this._config.master_entity}"
master_name: "${this._config.master_name}"
accent_color: "${this._config.accent_color}"
layout: ${this._config.layout}
theme: ${this._config.theme}
show_visual: ${this._config.show_visual}
show_presets: ${this._config.show_presets}
use_light_color: ${this._config.use_light_color}
live_update: ${this._config.live_update}
presets:
${presetsYaml}
${entitiesBlock}`;
  }
}

class ModernMehrfachDimmFarbSchalterEditor extends HTMLElement {
  constructor() {
    super();
    this.attachShadow({ mode: 'open' });
    this._config = { entities: [] };
    this._hass = null;
  }

  setConfig(config) {
    const raw = Array.isArray(config.entities) ? config.entities : [];
    this._config = {
      title: 'Esstisch',
      subtitle: '',
      master_entity: '',
      master_name: '',
      accent_color: '#f59e0b',
      layout: 'grid',
      theme: 'auto',
      show_visual: true,
      show_presets: true,
      use_light_color: false,
      live_update: false,
      ...config,
      entities: raw.map((item) =>
        typeof item === 'string'
          ? { entity: item, name: '' }
          : { entity: item.entity || '', name: item.name || '' }
      )
    };
    this._render();
  }

  set hass(hass) {
    this._hass = hass;
    const dl = this.shadowRoot?.getElementById('light-entities-list');
    if (dl && dl.children.length === 0) {
      this._populateDatalist(dl);
    }
  }

  _populateDatalist(dl) {
    if (!this._hass?.states) return;
    const lights = Object.keys(this._hass.states).filter((eid) => eid.startsWith('light.'));
    dl.innerHTML = lights
      .map((eid) => {
        const fn = this._hass.states[eid].attributes?.friendly_name || eid;
        return `<option value="${eid}">${fn}</option>`;
      })
      .join('');
  }

  _emitChange() {
    this.dispatchEvent(
      new CustomEvent('config-changed', {
        detail: { config: this._config },
        bubbles: true,
        composed: true
      })
    );
  }

  _esc(s) {
    return String(s ?? '')
      .replace(/&/g, '&amp;')
      .replace(/"/g, '&quot;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');
  }

  _render() {
    this.shadowRoot.innerHTML = `
      <style>
        .editor {
          display: flex;
          flex-direction: column;
          gap: 12px;
          padding: 8px 0;
          font-family: inherit;
        }
        .row {
          display: flex;
          flex-direction: column;
          gap: 4px;
        }
        .row-2 {
          display: grid;
          grid-template-columns: 1fr 1fr;
          gap: 10px;
        }
        .row-inline {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 10px;
        }
        label {
          font-size: 0.84rem;
          font-weight: 600;
          color: var(--primary-text-color);
        }
        .hint {
          font-size: 0.74rem;
          color: var(--secondary-text-color);
        }
        input[type="text"], select {
          padding: 8px 10px;
          border-radius: 8px;
          border: 1px solid var(--divider-color, #444);
          background: var(--card-background-color, #1c1c1e);
          color: var(--primary-text-color, #fff);
          font-size: 0.88rem;
          box-sizing: border-box;
          width: 100%;
        }
        .entities-box {
          display: flex;
          flex-direction: column;
          gap: 8px;
        }
        .ent-row {
          display: grid;
          grid-template-columns: 1.2fr 0.9fr auto;
          gap: 6px;
          align-items: center;
        }
        .btn {
          background: var(--secondary-background-color, #2a2a2e);
          border: 1px solid var(--divider-color, #444);
          color: var(--primary-text-color, #fff);
          border-radius: 8px;
          padding: 6px 10px;
          font-size: 0.8rem;
          font-weight: 600;
          cursor: pointer;
        }
        .btn.del:hover {
          color: #ef4444;
          border-color: #ef4444;
        }
      </style>

      <datalist id="light-entities-list"></datalist>

      <div class="editor">
        <div class="row-2">
          <div class="row">
            <label>Kartentitel</label>
            <input type="text" id="ed-title" value="${this._esc(this._config.title)}" />
          </div>
          <div class="row">
            <label>Name der Master-Kachel</label>
            <input type="text" id="ed-master-name" value="${this._esc(this._config.master_name)}" placeholder="leer = automatisch" />
          </div>
        </div>

        <div class="row">
          <label>Untertitel</label>
          <input type="text" id="ed-subtitle" value="${this._esc(this._config.subtitle)}" placeholder="leer = automatisch" />
        </div>

        <div class="row-2">
          <div class="row">
            <label>Master-/Gruppen-Entität</label>
            <input type="text" id="ed-master-entity" list="light-entities-list" value="${this._esc(this._config.master_entity)}" placeholder="z. B. light.esstisch_alle" />
            <span class="hint">Wenn unten keine Einzelleuchten stehen, werden die Mitglieder automatisch aus dieser Gruppe geladen.</span>
          </div>
          <div class="row">
            <label>Layout & Theme</label>
            <div class="row-2">
              <select id="ed-layout">
                <option value="grid" ${this._config.layout !== 'list' ? 'selected' : ''}>Grid</option>
                <option value="list" ${this._config.layout === 'list' ? 'selected' : ''}>Liste</option>
              </select>
              <select id="ed-theme">
                <option value="auto" ${this._config.theme === 'auto' ? 'selected' : ''}>Auto</option>
                <option value="dark" ${this._config.theme === 'dark' ? 'selected' : ''}>Dark</option>
                <option value="light" ${this._config.theme === 'light' ? 'selected' : ''}>Light</option>
              </select>
            </div>
          </div>
        </div>

        <div class="row-inline">
          <label>Akzentfarbe</label>
          <input type="color" id="ed-accent" value="${this._esc(this._config.accent_color)}" />
        </div>

        <div class="row-inline">
          <label>SVG-Pendelleuchten-Vorschau anzeigen</label>
          <input type="checkbox" id="ed-visual" ${this._config.show_visual !== false ? 'checked' : ''} />
        </div>

        <div class="row-inline">
          <label>Schnellwahl-Presets anzeigen (oben rechts)</label>
          <input type="checkbox" id="ed-presets" ${this._config.show_presets !== false ? 'checked' : ''} />
        </div>

        <div class="row-inline">
          <label>Tatsächliche RGB-Farbe der Lampen übernehmen</label>
          <input type="checkbox" id="ed-lightcol" ${this._config.use_light_color === true ? 'checked' : ''} />
        </div>

        <div class="row-inline">
          <label>Live während des Ziehens senden</label>
          <input type="checkbox" id="ed-live" ${this._config.live_update === true ? 'checked' : ''} />
        </div>

        <div class="row">
          <label>Einzelne Leuchten (optional bei Gruppen-Entität)</label>
          <div class="entities-box">
            ${this._config.entities
              .map(
                (item, i) => `
              <div class="ent-row">
                <input type="text" list="light-entities-list" data-ent-id="${i}" value="${this._esc(item.entity)}" placeholder="light.esstisch_${i + 1}" />
                <input type="text" data-ent-name="${i}" value="${this._esc(item.name)}" placeholder="Esstisch ${i + 1}" />
                <button class="btn del" data-ent-del="${i}" title="Entfernen">×</button>
              </div>
            `
              )
              .join('')}
          </div>
          <button class="btn" id="ed-add-light" style="align-self:flex-start; margin-top:4px;">+ Leuchte hinzufügen</button>
        </div>
      </div>
    `;

    this._populateDatalist(this.shadowRoot.getElementById('light-entities-list'));

    this.shadowRoot.getElementById('ed-title').addEventListener('input', (e) => {
      this._config = { ...this._config, title: e.target.value };
      this._emitChange();
    });
    this.shadowRoot.getElementById('ed-subtitle').addEventListener('input', (e) => {
      this._config = { ...this._config, subtitle: e.target.value };
      this._emitChange();
    });
    this.shadowRoot.getElementById('ed-master-name').addEventListener('input', (e) => {
      this._config = { ...this._config, master_name: e.target.value };
      this._emitChange();
    });
    this.shadowRoot.getElementById('ed-master-entity').addEventListener('change', (e) => {
      this._config = { ...this._config, master_entity: e.target.value.trim() };
      this._emitChange();
    });
    this.shadowRoot.getElementById('ed-layout').addEventListener('change', (e) => {
      this._config = { ...this._config, layout: e.target.value };
      this._emitChange();
    });
    this.shadowRoot.getElementById('ed-theme').addEventListener('change', (e) => {
      this._config = { ...this._config, theme: e.target.value };
      this._emitChange();
    });
    this.shadowRoot.getElementById('ed-accent').addEventListener('input', (e) => {
      this._config = { ...this._config, accent_color: e.target.value };
      this._emitChange();
    });
    this.shadowRoot.getElementById('ed-visual').addEventListener('change', (e) => {
      this._config = { ...this._config, show_visual: e.target.checked };
      this._emitChange();
    });
    this.shadowRoot.getElementById('ed-presets').addEventListener('change', (e) => {
      this._config = { ...this._config, show_presets: e.target.checked };
      this._emitChange();
    });
    this.shadowRoot.getElementById('ed-lightcol').addEventListener('change', (e) => {
      this._config = { ...this._config, use_light_color: e.target.checked };
      this._emitChange();
    });
    this.shadowRoot.getElementById('ed-live').addEventListener('change', (e) => {
      this._config = { ...this._config, live_update: e.target.checked };
      this._emitChange();
    });

    this.shadowRoot.querySelectorAll('[data-ent-id]').forEach((el) => {
      el.addEventListener('change', (e) => {
        const idx = Number(e.target.getAttribute('data-ent-id'));
        const next = this._config.entities.map((it, i) =>
          i === idx ? { ...it, entity: e.target.value.trim() } : it
        );
        this._config = { ...this._config, entities: next };
        this._emitChange();
      });
    });

    this.shadowRoot.querySelectorAll('[data-ent-name]').forEach((el) => {
      el.addEventListener('input', (e) => {
        const idx = Number(e.target.getAttribute('data-ent-name'));
        const next = this._config.entities.map((it, i) =>
          i === idx ? { ...it, name: e.target.value } : it
        );
        this._config = { ...this._config, entities: next };
        this._emitChange();
      });
    });

    this.shadowRoot.querySelectorAll('[data-ent-del]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        const idx = Number(e.target.getAttribute('data-ent-del'));
        const next = this._config.entities.filter((_, i) => i !== idx);
        this._config = { ...this._config, entities: next };
        this._emitChange();
        this._render();
      });
    });

    this.shadowRoot.getElementById('ed-add-light').addEventListener('click', () => {
      const next = [
        ...this._config.entities,
        { entity: '', name: `Leuchte ${this._config.entities.length + 1}` }
      ];
      this._config = { ...this._config, entities: next };
      this._emitChange();
      this._render();
    });
  }
}

customElements.define('modern-mehrfach-dimm-farb-schalter', ModernMehrfachDimmFarbSchalter);
customElements.define('modern-mehrfach-dimm-farb-schalter-editor', ModernMehrfachDimmFarbSchalterEditor);

window.customCards = window.customCards || [];
window.customCards.push({
  type: 'modern-mehrfach-dimm-farb-schalter',
  name: 'Modern Mehrfach-Dimm-Farb-Schalter',
  description: 'Moderne Mehrfach-Dimmer-Kachel mit Farbauswahl, Dark/Light-Support, automatischer Gruppenerkennung und KPI-Übersicht.'
});