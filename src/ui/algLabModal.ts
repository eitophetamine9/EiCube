import {
  computeAlgMetrics,
  computeAlgorithmOrder,
  mirrorAlgorithm,
  simplifyAlgorithm,
} from '../cube/algMetrics';
import { invertAlgorithm } from '../cube/notation';
import { parseCustomScramble } from '../cube/scramble';
import {
  addAlgFavorite,
  FavoriteAlgorithm,
  loadAlgFavorites,
  removeAlgFavorite,
} from './algFavorites';
import { attachModalFocusTrap } from './toolsPopover';
import { toast } from './toast';

export interface AlgLabCallbacks {
  onRunAlgorithm: (notation: string) => void;
  onSetupInverse: (notation: string) => void;
}

const escHtml = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export class AlgLabModal {
  private modalEl: HTMLElement | null = null;
  private previouslyFocusedEl: HTMLElement | null = null;
  private detachFocusTrap: (() => void) | null = null;
  private callbacks: AlgLabCallbacks;
  private currentAlg: string = "R U R' U' R' F R2 U' R' U' R U R' F'";
  private favorites: FavoriteAlgorithm[] = loadAlgFavorites();

  constructor(callbacks: AlgLabCallbacks) {
    this.callbacks = callbacks;
    if (typeof document !== 'undefined') {
      this.createModal();
    }
  }

  public isOpen(): boolean {
    return Boolean(this.modalEl?.classList.contains('is-open'));
  }

  public open(initialAlg?: string): void {
    if (initialAlg && initialAlg.trim()) {
      this.currentAlg = initialAlg.trim();
    }
    this.favorites = loadAlgFavorites();
    if (!this.modalEl) return;
    this.previouslyFocusedEl = document.activeElement as HTMLElement | null;
    this.renderBody();
    this.modalEl.classList.add('is-open');
    this.modalEl.setAttribute('aria-hidden', 'false');
    this.detachFocusTrap?.();
    this.detachFocusTrap = attachModalFocusTrap(this.modalEl);
    this.modalEl.querySelector<HTMLTextAreaElement>('#alg-lab-input')?.focus();
  }

  public close(): void {
    if (!this.modalEl) return;
    this.detachFocusTrap?.();
    this.detachFocusTrap = null;
    this.modalEl.classList.remove('is-open');
    this.modalEl.setAttribute('aria-hidden', 'true');
    this.previouslyFocusedEl?.focus();
    this.previouslyFocusedEl = null;
  }

  private createModal(): void {
    const modal = document.createElement('div');
    modal.className = 'modal-backdrop';
    modal.setAttribute('aria-hidden', 'true');
    modal.setAttribute('role', 'dialog');
    modal.setAttribute('aria-modal', 'true');
    modal.setAttribute('aria-labelledby', 'alg-lab-title');
    modal.innerHTML = `
      <div class="modal-card modal-card-wide">
        <div class="modal-header">
          <div class="modal-header-left">
            <h2 id="alg-lab-title" class="modal-title">Algorithm Lab Sandbox</h2>
            <span class="modal-badge">HTM · QTM · STM · Order</span>
          </div>
          <button class="modal-close" aria-label="Close Algorithm Lab">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <line x1="18" y1="6" x2="6" y2="18"></line>
              <line x1="6" y1="6" x2="18" y2="18"></line>
            </svg>
          </button>
        </div>
        <div class="modal-body" id="alg-lab-body"></div>
        <div class="modal-footer">
          <button type="button" id="btn-close-alg-lab" class="btn btn-secondary">Close</button>
        </div>
      </div>
    `;
    document.body.appendChild(modal);
    this.modalEl = modal;

    modal.querySelector('.modal-close')?.addEventListener('click', () => this.close());
    modal.querySelector('#btn-close-alg-lab')?.addEventListener('click', () => this.close());
    modal.addEventListener('click', (e) => {
      if (e.target === modal) this.close();
    });
    window.addEventListener('keydown', (e) => {
      if (this.isOpen() && e.key === 'Escape') {
        this.close();
      }
    });
  }

  private renderMetricsStrip(container: HTMLElement): void {
    const metrics = computeAlgMetrics(this.currentAlg);
    const parsed3x3 = parseCustomScramble(this.currentAlg, '3x3');
    const order =
      parsed3x3.valid && metrics.tokenCount > 0 && metrics.tokenCount <= 40
        ? computeAlgorithmOrder(this.currentAlg, 3)
        : 0;

    const strip = container.querySelector<HTMLElement>('#alg-lab-metrics');
    if (!strip) return;
    strip.innerHTML = `
      <div class="alg-metric-pill"><span>HTM</span><strong>${metrics.htm}</strong></div>
      <div class="alg-metric-pill"><span>QTM</span><strong>${metrics.qtm}</strong></div>
      <div class="alg-metric-pill"><span>STM</span><strong>${metrics.stm}</strong></div>
      <div class="alg-metric-pill"><span>Cycle Order</span><strong>${order > 0 ? `×${order}` : '--'}</strong></div>
    `;
  }

  private renderBody(): void {
    const body = this.modalEl?.querySelector<HTMLElement>('#alg-lab-body');
    if (!body) return;

    body.innerHTML = `
      <div class="alg-lab-editor">
        <label class="alg-lab-label" for="alg-lab-input">Algorithm Notation</label>
        <textarea id="alg-lab-input" class="alg-lab-textarea" rows="2" placeholder="e.g. R U R' U' R' F R2 U' R' U' R U R' F'">${escHtml(this.currentAlg)}</textarea>
        <div id="alg-lab-metrics" class="alg-lab-metrics-row"></div>

        <div class="alg-lab-transforms">
          <button type="button" class="btn btn-xs btn-secondary" id="btn-alg-mirror">Mirror (L/R)</button>
          <button type="button" class="btn btn-xs btn-secondary" id="btn-alg-invert">Invert</button>
          <button type="button" class="btn btn-xs btn-secondary" id="btn-alg-simplify">Simplify</button>
          <button type="button" class="btn btn-xs btn-secondary" id="btn-alg-share">Copy Share Link</button>
        </div>

        <div class="alg-lab-run-row">
          <button type="button" class="btn btn-sm btn-primary" id="btn-alg-run">Run on 3D Cube</button>
          <button type="button" class="btn btn-sm btn-secondary" id="btn-alg-setup-inv">Setup Inverse (Practice)</button>
        </div>
      </div>

      <div class="alg-lab-save-row">
        <input type="text" id="alg-lab-fav-name" class="tools-scramble-input" placeholder="Favorite name (e.g. My T-Perm)" aria-label="Favorite algorithm name" />
        <button type="button" class="btn btn-sm btn-secondary" id="btn-alg-save-fav">Save Favorite</button>
      </div>

      <div class="alg-lab-favs">
        <div class="tools-section-heading">Saved Favorites (${this.favorites.length})</div>
        ${
          this.favorites.length === 0
            ? `<div class="stats-empty-box">No saved algorithms yet. Test an algorithm above and save your favorites here.</div>`
            : `<div class="alg-fav-list">
                ${this.favorites
                  .map(
                    (f) => `
                  <div class="alg-fav-item">
                    <div class="alg-fav-info">
                      <strong>${escHtml(f.name)}</strong>
                      <code>${escHtml(f.notation)}</code>
                    </div>
                    <div class="alg-fav-actions">
                      <button type="button" class="btn btn-xs btn-secondary" data-fav-load="${escHtml(f.id)}">Load</button>
                      <button type="button" class="btn btn-xs btn-secondary" data-fav-del="${escHtml(f.id)}" aria-label="Delete ${escHtml(f.name)}">Del</button>
                    </div>
                  </div>
                `
                  )
                  .join('')}
              </div>`
        }
      </div>
    `;

    this.renderMetricsStrip(body);

    const textarea = body.querySelector<HTMLTextAreaElement>('#alg-lab-input');
    textarea?.addEventListener('input', () => {
      this.currentAlg = textarea.value;
      this.renderMetricsStrip(body);
    });

    const syncTextarea = (nextVal: string) => {
      this.currentAlg = nextVal;
      if (textarea) textarea.value = nextVal;
      this.renderMetricsStrip(body);
    };

    body.querySelector('#btn-alg-mirror')?.addEventListener('click', () => {
      syncTextarea(mirrorAlgorithm(this.currentAlg));
      toast.show('Mirrored algorithm (L/R).');
    });

    body.querySelector('#btn-alg-invert')?.addEventListener('click', () => {
      syncTextarea(invertAlgorithm(this.currentAlg));
      toast.show('Inverted algorithm.');
    });

    body.querySelector('#btn-alg-simplify')?.addEventListener('click', () => {
      syncTextarea(simplifyAlgorithm(this.currentAlg));
      toast.show('Simplified redundant adjacent moves.');
    });

    body.querySelector('#btn-alg-share')?.addEventListener('click', async () => {
      const cleaned = this.currentAlg.trim();
      if (!cleaned) return;
      const url = `${window.location.origin}${window.location.pathname}?puzzle=3x3&alg=${encodeURIComponent(cleaned)}`;
      try {
        await navigator.clipboard.writeText(url);
        toast.show('Copied shareable Algorithm link!');
      } catch {
        toast.show('Copy failed in this browser.');
      }
    });

    body.querySelector('#btn-alg-run')?.addEventListener('click', () => {
      const cleaned = this.currentAlg.trim();
      if (!cleaned) return;
      this.close();
      this.callbacks.onRunAlgorithm(cleaned);
    });

    body.querySelector('#btn-alg-setup-inv')?.addEventListener('click', () => {
      const cleaned = this.currentAlg.trim();
      if (!cleaned) return;
      this.close();
      this.callbacks.onSetupInverse(cleaned);
    });

    body.querySelector('#btn-alg-save-fav')?.addEventListener('click', () => {
      const nameInput = body.querySelector<HTMLInputElement>('#alg-lab-fav-name');
      const cleaned = this.currentAlg.trim();
      if (!cleaned) {
        toast.show('Enter an algorithm first.');
        return;
      }
      this.favorites = addAlgFavorite(this.favorites, nameInput?.value || 'Custom Alg', cleaned);
      toast.show('Saved to Favorites!');
      this.renderBody();
    });

    body.querySelectorAll<HTMLButtonElement>('[data-fav-load]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const found = this.favorites.find((f) => f.id === btn.dataset.favLoad);
        if (found) syncTextarea(found.notation);
      });
    });

    body.querySelectorAll<HTMLButtonElement>('[data-fav-del]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.dataset.favDel;
        if (!id) return;
        this.favorites = removeAlgFavorite(this.favorites, id);
        this.renderBody();
      });
    });
  }
}
