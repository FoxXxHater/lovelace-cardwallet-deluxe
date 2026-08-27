/**
 * CardWallet — a Lovelace card for the CardWallet integration.
 *
 * Talks to the integration over the WebSocket API (the connection Lovelace
 * already holds), draws barcodes and QR codes itself, and can read a new card
 * with the device camera where the browser offers a barcode detector.
 */

import {
  encodeBarcode,
  groupCode,
  BarcodeError,
  DRAWABLE_FORMATS,
  formatFromScanner,
  isMatrixFormat,
} from './lib/barcode.js';
import { encodeQr, QrError } from './lib/qr.js';
import styles from './cardwallet-style.css';

const CARD_VERSION = '3.0.0';

/* eslint-disable no-console */
console.info(
  `%c CARDWALLET DELUXE %c ${CARD_VERSION} `,
  'background:#0a6e9e;color:#fff;border-radius:3px 0 0 3px;padding:2px 4px',
  'background:#131a21;color:#fff;border-radius:0 3px 3px 0;padding:2px 4px'
);

/* ------------------------------------------------------------------ *
 * Wording
 * ------------------------------------------------------------------ */

const STRINGS = {
  en: {
    title: 'Wallet',
    mine: 'My cards',
    shared: 'Shared',
    add: 'Add card',
    empty: 'No cards yet.',
    emptyHint: 'Add one with the plus button — scan it or type the number.',
    name: 'Name',
    code: 'Card number',
    format: 'Barcode format',
    colour: 'Colour',
    shareIt: 'Share with the household',
    save: 'Save',
    cancel: 'Cancel',
    edit: 'Edit',
    delete: 'Delete',
    confirmDelete: 'Delete this card?',
    scan: 'Scan',
    switchQr: 'Show as QR',
    switchBarcode: 'Show as barcode',
    close: 'Close',
    cameraStart: 'Point the camera at the barcode.',
    noDetector: 'This browser cannot scan barcodes. Type the number instead.',
    noSecure: 'The camera needs an HTTPS connection to Home Assistant.',
    cameraFailed: 'Camera unavailable',
    torch: 'Torch',
    notDrawable: 'This card cannot draw a %s code.',
    savingFailed: 'Could not save',
    loadFailed: 'Could not load cards',
    by: 'by',
    autoColour: 'Automatic colour',
    kind: 'Type',
    kindBarcode: 'Barcode',
    kindQr: 'QR code',
    scannedAs: 'Read as %s.',
    scannedUnknown: 'Read, but the type is unknown — please pick it yourself.',
  },
  de: {
    title: 'Kartenmappe',
    mine: 'Meine Karten',
    shared: 'Geteilt',
    add: 'Karte hinzufügen',
    empty: 'Noch keine Karten.',
    emptyHint: 'Über das Plus anlegen — scannen oder Nummer eintippen.',
    name: 'Name',
    code: 'Kartennummer',
    format: 'Barcode-Format',
    colour: 'Farbe',
    shareIt: 'Mit dem Haushalt teilen',
    save: 'Speichern',
    cancel: 'Abbrechen',
    edit: 'Bearbeiten',
    delete: 'Löschen',
    confirmDelete: 'Diese Karte löschen?',
    scan: 'Scannen',
    switchQr: 'Als QR anzeigen',
    switchBarcode: 'Als Barcode anzeigen',
    close: 'Schließen',
    cameraStart: 'Kamera auf den Barcode halten.',
    noDetector: 'Dieser Browser kann keine Barcodes lesen. Nummer bitte eintippen.',
    noSecure: 'Die Kamera braucht eine HTTPS-Verbindung zu Home Assistant.',
    cameraFailed: 'Kamera nicht verfügbar',
    torch: 'Licht',
    notDrawable: 'Diese Karte kann kein %s zeichnen.',
    savingFailed: 'Speichern fehlgeschlagen',
    loadFailed: 'Karten konnten nicht geladen werden',
    by: 'von',
    autoColour: 'Farbe automatisch',
    kind: 'Typ',
    kindBarcode: 'Barcode',
    kindQr: 'QR-Code',
    scannedAs: 'Als %s erkannt.',
    scannedUnknown: 'Gelesen, aber der Typ ist unklar — bitte selbst wählen.',
  },
};

/* ------------------------------------------------------------------ *
 * Small helpers
 * ------------------------------------------------------------------ */

const PALETTE = [
  '#0a6e9e', '#1b6b4f', '#9c4e1b', '#7b2d5e',
  '#2f4858', '#8a1f2b', '#4a5d23', '#3b3a6b',
];

function hashString(value) {
  let hash = 0;
  for (let i = 0; i < value.length; i += 1) {
    hash = (hash * 31 + value.charCodeAt(i)) >>> 0;
  }
  return hash;
}

function tileColour(card) {
  if (card.color && /^#[0-9a-f]{3,6}$/i.test(card.color)) return card.color;
  return PALETTE[hashString(card.name || card.card_id || '') % PALETTE.length];
}

/** Darken a hex colour for the tile's gradient end. */
function darken(hex, amount = 0.34) {
  let value = hex.replace('#', '');
  if (value.length === 3) value = value.split('').map((c) => c + c).join('');
  const num = parseInt(value, 16);
  const channels = [num >> 16, (num >> 8) & 255, num & 255].map((c) =>
    Math.max(0, Math.round(c * (1 - amount)))
  );
  return `#${channels.map((c) => c.toString(16).padStart(2, '0')).join('')}`;
}

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (char) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[char]));
}

/** Render a 1D module pattern as SVG, merging adjacent bars into one rect. */
function barcodeSvg(modules, height = 100, quiet = 10) {
  const width = modules.length + quiet * 2;
  let rects = '';
  let run = 0;
  for (let i = 0; i <= modules.length; i += 1) {
    if (modules[i] === '1') {
      run += 1;
    } else if (run > 0) {
      rects += `<rect x="${quiet + i - run}" y="0" width="${run}" height="${height}"/>`;
      run = 0;
    }
  }
  return `<svg viewBox="0 0 ${width} ${height}" preserveAspectRatio="none"
    shape-rendering="crispEdges" role="img" style="height:110px" fill="#000">${rects}</svg>`;
}

/** Render a QR matrix as SVG, merging horizontal runs. */
function qrSvg(matrix, quiet = 3) {
  const size = matrix.length;
  const side = size + quiet * 2;
  let rects = '';
  for (let r = 0; r < size; r += 1) {
    let run = 0;
    for (let c = 0; c <= size; c += 1) {
      if (matrix[r][c] === 1) {
        run += 1;
      } else if (run > 0) {
        rects += `<rect x="${quiet + c - run}" y="${quiet + r}" width="${run}" height="1"/>`;
        run = 0;
      }
    }
  }
  return `<svg viewBox="0 0 ${side} ${side}" shape-rendering="crispEdges"
    role="img" fill="#000">${rects}</svg>`;
}

function icon(name, extra = '') {
  return `<ha-icon icon="mdi:${name}" ${extra}></ha-icon>`;
}

/* ------------------------------------------------------------------ *
 * The card
 * ------------------------------------------------------------------ */

class CardWalletCard extends HTMLElement {
  constructor() {
    super();
    this.attachShadow({ mode: 'open' });

    this._cards = [];
    this._tab = 'mine';
    this._loaded = false;
    this._error = null;
    this._viewMode = {};
    this._unsubscribe = null;
    this._wakeLock = null;
    this._stream = null;

    const style = document.createElement('style');
    style.textContent = styles;

    this._root = document.createElement('ha-card');
    this._body = document.createElement('div');
    this._body.className = 'wrap';
    this._root.appendChild(this._body);

    this._layer = document.createElement('div'); // dialogs live here

    this.shadowRoot.append(style, this._root, this._layer);

    this._onKeyDown = (event) => {
      if (event.key === 'Escape') this._closeTop();
    };
  }

  /* ---------------- Lovelace plumbing ---------------- */

  static getStubConfig() {
    return { type: 'custom:cardwallet-deluxe-card' };
  }

  setConfig(config) {
    this._config = {
      title: null,
      columns: null,
      show_shared: true,
      default_view: 'barcode',
      ...config,
    };
    if (this._config.columns) {
      this.style.setProperty('--cw-columns', String(this._config.columns));
    }
    this._renderList();
  }

  getCardSize() {
    return 3;
  }

  set hass(hass) {
    const first = !this._hass;
    this._hass = hass;
    if (first) {
      this._load();
      this._subscribe();
    }
  }

  connectedCallback() {
    window.addEventListener('keydown', this._onKeyDown);
    if (this._hass && !this._unsubscribe) this._subscribe();
  }

  disconnectedCallback() {
    window.removeEventListener('keydown', this._onKeyDown);
    this._stopCamera();
    this._releaseWakeLock();
    if (this._unsubscribe) {
      this._unsubscribe();
      this._unsubscribe = null;
    }
  }

  get _t() {
    const language = this._hass?.locale?.language || this._hass?.language || 'en';
    return STRINGS[language.slice(0, 2)] || STRINGS.en;
  }

  /* ---------------- data ---------------- */

  async _subscribe() {
    try {
      this._unsubscribe = await this._hass.connection.subscribeMessage(
        () => this._load(),
        { type: 'cardwallet_deluxe/subscribe' }
      );
    } catch (err) {
      // An older integration without the subscribe command: polling on every
      // hass update would be wasteful, so the card simply refreshes on writes.
      this._unsubscribe = null;
    }
  }

  async _load() {
    try {
      const result = await this._hass.callWS({ type: 'cardwallet_deluxe/list' });
      this._cards = result.cards || [];
      this._error = null;
    } catch (err) {
      this._error = `${this._t.loadFailed}: ${err?.message || err}`;
    }
    this._loaded = true;
    this._renderList();
  }

  get _mine() {
    const me = this._hass?.user?.id;
    return this._cards.filter((card) => card.user_id === me);
  }

  get _shared() {
    const me = this._hass?.user?.id;
    return this._cards.filter((card) => card.user_id !== me);
  }

  /* ---------------- list ---------------- */

  _renderList() {
    if (!this._config) return;
    const t = this._t;
    const hasShared = this._config.show_shared && this._shared.length > 0;
    const cards = this._tab === 'shared' && hasShared ? this._shared : this._mine;

    const tiles = cards
      .map((card) => {
        const colour = tileColour(card);
        return `
          <button class="tile" data-open="${escapeHtml(card.card_id)}"
                  style="--tile:${colour};--tile-dark:${darken(colour)}">
            <span class="name">${escapeHtml(card.name)}</span>
            <span class="meta">
              ${card.user_id !== this._hass?.user?.id
                ? `${icon('account')}${escapeHtml(card.owner || '')}`
                : `${escapeHtml(card.format || 'CODE128')}`}
              ${card.shared && card.user_id === this._hass?.user?.id ? icon('account-multiple') : ''}
            </span>
          </button>`;
      })
      .join('');

    const skeletons = '<div class="skeleton"></div>'.repeat(3);

    this._body.innerHTML = `
      <div class="head">
        <h2>${escapeHtml(this._config.title ?? t.title)}</h2>
        <button class="icon-btn primary" id="add" title="${t.add}" aria-label="${t.add}">
          ${icon('plus')}
        </button>
      </div>
      ${hasShared ? `
        <div class="tabs" role="tablist">
          <button role="tab" data-tab="mine" aria-selected="${this._tab !== 'shared'}">${t.mine}</button>
          <button role="tab" data-tab="shared" aria-selected="${this._tab === 'shared'}">${t.shared}</button>
        </div>` : ''}
      ${this._error ? `<div class="error-bar">${escapeHtml(this._error)}</div>` : ''}
      ${!this._loaded
        ? `<div class="grid">${skeletons}</div>`
        : cards.length
          ? `<div class="grid">${tiles}</div>`
          : `<div class="empty">${icon('wallet-outline')}
               <div><strong>${t.empty}</strong></div>
               <div class="hint">${t.emptyHint}</div>
             </div>`}
    `;

    this._body.querySelector('#add')?.addEventListener('click', () => this._openForm(null));
    this._body.querySelectorAll('[data-tab]').forEach((tab) => {
      tab.addEventListener('click', () => {
        this._tab = tab.dataset.tab;
        this._renderList();
      });
    });
    this._body.querySelectorAll('[data-open]').forEach((tile) => {
      tile.addEventListener('click', () => this._openCard(tile.dataset.open));
    });
  }

  /* ---------------- overlays ---------------- */

  _overlay(contentHtml, { onClose } = {}) {
    const overlay = document.createElement('div');
    overlay.className = 'overlay';
    overlay.innerHTML = `<div class="sheet" role="dialog" aria-modal="true">${contentHtml}</div>`;
    overlay.addEventListener('click', (event) => {
      if (event.target === overlay) this._close(overlay, onClose);
    });
    overlay._onClose = onClose;
    this._layer.appendChild(overlay);
    return overlay;
  }

  _close(overlay, onClose) {
    if (onClose) onClose();
    overlay.remove();
  }

  _closeTop() {
    const overlays = this._layer.querySelectorAll('.overlay');
    const top = overlays[overlays.length - 1];
    if (top) this._close(top, top._onClose);
  }

  /* ---------------- card detail ---------------- */

  async _requestWakeLock() {
    try {
      this._wakeLock = await navigator.wakeLock?.request('screen');
    } catch (err) {
      this._wakeLock = null;
    }
  }

  _releaseWakeLock() {
    try {
      this._wakeLock?.release();
    } catch (err) {
      /* nothing to do */
    }
    this._wakeLock = null;
  }

  _codeMarkup(card, mode) {
    const t = this._t;
    try {
      if (mode === 'qr') {
        const qr = encodeQr(card.code);
        return `<div class="plate qr">${qrSvg(qr.matrix)}
          <div class="digits">${escapeHtml(groupCode(card.code, 'QR'))}</div></div>`;
      }
      // Showing a QR card as a barcode is an explicit request from the detail
      // view; CODE128 takes anything, so it is the fallback for that case.
      const format = isMatrixFormat(card.format) ? 'CODE128' : card.format || 'CODE128';
      const encoded = encodeBarcode(card.code, format);
      return `<div class="plate">${barcodeSvg(encoded.modules)}
        <div class="digits">${escapeHtml(groupCode(card.code, encoded.format))}</div></div>`;
    } catch (err) {
      const message =
        err instanceof BarcodeError || err instanceof QrError
          ? err.message
          : t.notDrawable.replace('%s', card.format || '');
      return `<div class="plate"><div class="bad">${escapeHtml(message)}</div>
        <div class="digits">${escapeHtml(card.code)}</div></div>`;
    }
  }

  _openCard(cardId) {
    const card = this._cards.find((item) => item.card_id === cardId);
    if (!card) return;

    const t = this._t;
    const mine = card.user_id === this._hass?.user?.id;
    // What the card was saved as wins; default_view only decides for cards that
    // are not QR to begin with.
    const stored = isMatrixFormat(card.format) ? 'qr' : null;
    const mode =
      this._viewMode[cardId] ||
      stored ||
      (this._config.default_view === 'qr' ? 'qr' : 'barcode');

    const overlay = this._overlay(
      `
      <div class="sheet-head">
        <div style="flex:1;min-width:0">
          <h3>${escapeHtml(card.name)}</h3>
          ${!mine && card.owner ? `<div class="owner">${icon('account')}${t.by} ${escapeHtml(card.owner)}</div>` : ''}
        </div>
        <button class="icon-btn" id="close" aria-label="${t.close}">${icon('close')}</button>
      </div>
      <div id="code-slot">${this._codeMarkup(card, mode)}</div>
      <div class="actions">
        <button class="action" id="toggle">${icon('qrcode-scan')}
          ${mode === 'qr' ? t.switchBarcode : t.switchQr}</button>
        ${mine ? `<button class="action" id="edit">${icon('pencil')}${t.edit}</button>` : ''}
        ${mine ? `<button class="action danger" id="delete">${icon('trash-can-outline')}${t.delete}</button>` : ''}
      </div>`,
      { onClose: () => this._releaseWakeLock() }
    );

    this._requestWakeLock();

    overlay.querySelector('#close').addEventListener('click', () => this._close(overlay, overlay._onClose));
    overlay.querySelector('#toggle').addEventListener('click', () => {
      this._viewMode[cardId] = (this._viewMode[cardId] || mode) === 'qr' ? 'barcode' : 'qr';
      this._close(overlay, overlay._onClose);
      this._openCard(cardId);
    });
    overlay.querySelector('#edit')?.addEventListener('click', () => {
      this._close(overlay, overlay._onClose);
      this._openForm(card);
    });
    overlay.querySelector('#delete')?.addEventListener('click', async () => {
      if (!window.confirm(t.confirmDelete)) return;
      try {
        await this._hass.callWS({ type: 'cardwallet_deluxe/delete', card_id: card.card_id });
        this._close(overlay, overlay._onClose);
        this._load();
      } catch (err) {
        this._error = `${t.savingFailed}: ${err?.message || err}`;
        this._renderList();
      }
    });
  }

  /* ---------------- add / edit ---------------- */

  _openForm(card) {
    const t = this._t;
    const editing = Boolean(card);
    const current = card || { name: '', code: '', format: 'CODE128', color: null, shared: false };

    // The card is either a barcode or a QR code; the format list only applies to
    // the barcode side, so it is hidden when QR is chosen.
    const startsAsQr = isMatrixFormat(current.format);
    const barcodeFormat = startsAsQr ? 'CODE128' : current.format || 'CODE128';

    const formats = DRAWABLE_FORMATS.filter((f) => !isMatrixFormat(f))
      .map((f) => `<option value="${f}" ${f === barcodeFormat ? 'selected' : ''}>${f}</option>`)
      .join('');

    const swatches = [
      `<button class="swatch auto" data-colour="" aria-pressed="${!current.color}"
        title="${t.autoColour}" aria-label="${t.autoColour}"></button>`,
      ...PALETTE.map(
        (colour) => `<button class="swatch" data-colour="${colour}" style="background:${colour}"
          aria-pressed="${current.color === colour}" aria-label="${colour}"></button>`
      ),
    ].join('');

    const overlay = this._overlay(`
      <div class="sheet-head">
        <h3>${editing ? t.edit : t.add}</h3>
        <button class="icon-btn" id="close" aria-label="${t.close}">${icon('close')}</button>
      </div>
      <div class="field">
        <label for="f-name">${t.name}</label>
        <input id="f-name" type="text" value="${escapeHtml(current.name)}" maxlength="80" />
      </div>
      <div class="field">
        <label>${t.kind}</label>
        <div class="segment" role="group" aria-label="${t.kind}">
          <button type="button" data-kind="barcode" aria-pressed="${!startsAsQr}">
            ${icon('barcode')}${t.kindBarcode}</button>
          <button type="button" data-kind="qr" aria-pressed="${startsAsQr}">
            ${icon('qrcode')}${t.kindQr}</button>
        </div>
      </div>
      <div class="field">
        <label for="f-code">${t.code}</label>
        <div class="with-button">
          <input id="f-code" type="text" inputmode="${startsAsQr ? 'text' : 'numeric'}"
                 value="${escapeHtml(current.code)}" />
          <button class="action" id="f-scan" style="flex:0 0 auto;min-width:auto">
            ${icon('barcode-scan')}${t.scan}</button>
        </div>
      </div>
      <div class="field" id="f-format-field" ${startsAsQr ? 'hidden' : ''}>
        <label for="f-format">${t.format}</label>
        <select id="f-format">${formats}</select>
      </div>
      <div class="hint" id="f-scan-note" hidden></div>
      <div class="field">
        <label>${t.colour}</label>
        <div class="swatches">${swatches}</div>
      </div>
      <label class="toggle">
        <span>${t.shareIt}</span>
        <input id="f-shared" type="checkbox" ${current.shared ? 'checked' : ''} />
      </label>
      <div id="f-preview"></div>
      <div class="error-bar" id="f-error" style="display:none"></div>
      <div class="actions">
        <button class="action primary" id="f-save">${icon('content-save')}${t.save}</button>
        <button class="action" id="f-cancel">${t.cancel}</button>
      </div>
    `);

    const nameInput = overlay.querySelector('#f-name');
    const codeInput = overlay.querySelector('#f-code');
    const formatSelect = overlay.querySelector('#f-format');
    const sharedInput = overlay.querySelector('#f-shared');
    const preview = overlay.querySelector('#f-preview');
    const errorBar = overlay.querySelector('#f-error');
    const formatField = overlay.querySelector('#f-format-field');
    const scanNote = overlay.querySelector('#f-scan-note');
    let colour = current.color || null;
    let kind = startsAsQr ? 'qr' : 'barcode';

    const chosenFormat = () => (kind === 'qr' ? 'QR' : formatSelect.value);

    const renderPreview = () => {
      const value = codeInput.value.trim();
      if (!value) {
        preview.innerHTML = '';
        return;
      }
      preview.innerHTML = this._codeMarkup({ code: value, format: chosenFormat() }, kind);
    };

    const setKind = (next) => {
      kind = next;
      overlay.querySelectorAll('[data-kind]').forEach((button) => {
        button.setAttribute('aria-pressed', String(button.dataset.kind === kind));
      });
      formatField.hidden = kind === 'qr';
      // A QR usually holds text or a URL, a barcode almost always digits.
      codeInput.setAttribute('inputmode', kind === 'qr' ? 'text' : 'numeric');
      renderPreview();
    };

    overlay.querySelectorAll('[data-kind]').forEach((button) => {
      button.addEventListener('click', () => setKind(button.dataset.kind));
    });

    codeInput.addEventListener('input', renderPreview);
    formatSelect.addEventListener('change', renderPreview);
    renderPreview();

    overlay.querySelectorAll('.swatch').forEach((swatch) => {
      swatch.addEventListener('click', () => {
        const picked = swatch.dataset.colour || null;
        colour = picked === colour ? null : picked;
        overlay.querySelectorAll('.swatch').forEach((other) => {
          const value = other.dataset.colour || null;
          other.setAttribute('aria-pressed', String(value === colour));
        });
      });
    });

    overlay.querySelector('#f-scan').addEventListener('click', () => {
      this._openScanner((value, detectedFormat) => {
        codeInput.value = value;

        // The scanner knows what it just read, so the type is decided here
        // rather than left to the user.
        const format = formatFromScanner(detectedFormat);
        scanNote.hidden = false;

        if (!format) {
          scanNote.textContent = t.scannedUnknown;
        } else if (isMatrixFormat(format)) {
          scanNote.textContent = t.scannedAs.replace('%s', t.kindQr);
          setKind('qr');
          return;
        } else {
          scanNote.textContent = t.scannedAs.replace('%s', format);
          formatSelect.value = format;
          setKind('barcode');
          return;
        }

        renderPreview();
      });
    });

    const close = () => this._close(overlay);
    overlay.querySelector('#close').addEventListener('click', close);
    overlay.querySelector('#f-cancel').addEventListener('click', close);

    overlay.querySelector('#f-save').addEventListener('click', async (event) => {
      const button = event.currentTarget;
      button.disabled = true;
      errorBar.style.display = 'none';

      const payload = {
        name: nameInput.value.trim(),
        code: codeInput.value.trim(),
        format: chosenFormat(),
        color: colour,
        shared: sharedInput.checked,
      };

      try {
        if (editing) {
          await this._hass.callWS({ type: 'cardwallet_deluxe/update', card_id: card.card_id, ...payload });
        } else {
          await this._hass.callWS({ type: 'cardwallet_deluxe/add', ...payload });
        }
        close();
        this._load();
      } catch (err) {
        errorBar.textContent = `${t.savingFailed}: ${err?.message || err}`;
        errorBar.style.display = 'block';
        button.disabled = false;
      }
    });

    nameInput.focus();
  }

  /* ---------------- scanner ---------------- */

  _stopCamera() {
    this._scanning = false;
    if (this._stream) {
      this._stream.getTracks().forEach((track) => track.stop());
      this._stream = null;
    }
  }

  async _openScanner(onResult) {
    const t = this._t;

    if (!window.isSecureContext) {
      this._overlay(`
        <div class="sheet-head"><h3>${t.cameraFailed}</h3></div>
        <div class="hint">${t.noSecure}</div>
        <div class="actions"><button class="action" id="ok">${t.close}</button></div>`)
        .querySelector('#ok')
        .addEventListener('click', () => this._closeTop());
      return;
    }

    const hasDetector = 'BarcodeDetector' in window;

    const overlay = this._overlay(
      `
      <div class="sheet-head">
        <h3>${t.scan}</h3>
        <button class="icon-btn" id="close" aria-label="${t.close}">${icon('close')}</button>
      </div>
      <div class="scanner">
        <video id="video" playsinline muted autoplay></video>
        <div class="reticle"></div>
      </div>
      <div class="hint" id="status">${hasDetector ? t.cameraStart : t.noDetector}</div>
      <div class="actions">
        <button class="action" id="torch" style="display:none">${icon('flashlight')}${t.torch}</button>
        <button class="action" id="cancel">${t.cancel}</button>
      </div>`,
      { onClose: () => this._stopCamera() }
    );

    const video = overlay.querySelector('#video');
    const status = overlay.querySelector('#status');
    const torchButton = overlay.querySelector('#torch');
    const finish = () => this._close(overlay, overlay._onClose);

    overlay.querySelector('#close').addEventListener('click', finish);
    overlay.querySelector('#cancel').addEventListener('click', finish);

    try {
      this._stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 } },
        audio: false,
      });
    } catch (err) {
      status.textContent = `${t.cameraFailed}: ${err?.message || err}`;
      return;
    }

    video.srcObject = this._stream;
    // iOS needs the explicit play() call even with autoplay set.
    try {
      await video.play();
    } catch (err) {
      /* the autoplay attribute usually covers it */
    }

    const [track] = this._stream.getVideoTracks();
    if (track?.getCapabilities?.().torch) {
      torchButton.style.display = '';
      let on = false;
      torchButton.addEventListener('click', async () => {
        on = !on;
        try {
          await track.applyConstraints({ advanced: [{ torch: on }] });
        } catch (err) {
          torchButton.style.display = 'none';
        }
      });
    }

    if (!hasDetector) return;

    const detector = new window.BarcodeDetector();
    this._scanning = true;

    const tick = async () => {
      if (!this._scanning || !overlay.isConnected) return;
      try {
        const found = await detector.detect(video);
        if (found.length) {
          const hit = found[0];
          if (navigator.vibrate) navigator.vibrate(40);
          onResult(hit.rawValue, hit.format);
          finish();
          return;
        }
      } catch (err) {
        /* a frame that could not be analysed — try the next one */
      }
      setTimeout(tick, 220);
    };
    tick();
  }
}

customElements.define('cardwallet-deluxe-card', CardWalletCard);

window.customCards = window.customCards || [];
window.customCards.push({
  type: 'cardwallet-deluxe-card',
  name: 'CardWallet Deluxe',
  description: 'Loyalty and membership cards as a scannable barcode or QR code.',
  preview: false,
});
