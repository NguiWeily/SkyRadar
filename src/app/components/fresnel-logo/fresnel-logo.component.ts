import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { AuditService } from '../../services/audit.service';

@Component({
  selector: 'app-fresnel-logo',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div
      class="fresnel-identity"
      [class.fresnel-identity--horizontal]="isHorizontal()"
    >
      <div
        class="brand-hover-target"
        [class.brand-hover-target--horizontal]="isHorizontal()"
      >
        <div class="logo-showcase" aria-hidden="true">
          <svg
            class="fresnel-hero-logo"
            viewBox="0 0 100 100"
            fill="none"
            xmlns="http://www.w3.org/2000/svg"
          >
            <defs>
              <linearGradient id="sr-hero-ring" x1="10" y1="10" x2="90" y2="90" gradientUnits="userSpaceOnUse">
                <stop offset="0%" stop-color="#0EA5E9" />
                <stop offset="50%" stop-color="#6366F1" />
                <stop offset="100%" stop-color="#10B981" />
              </linearGradient>
              <linearGradient id="sr-hero-sweep" x1="50" y1="50" x2="86" y2="18" gradientUnits="userSpaceOnUse">
                <stop offset="0%" stop-color="#0EA5E9" stop-opacity="0.08" />
                <stop offset="100%" stop-color="#06B6D4" stop-opacity="0.58" />
              </linearGradient>
              <linearGradient id="sr-hero-core" x1="36" y1="36" x2="64" y2="64" gradientUnits="userSpaceOnUse">
                <stop offset="0%" stop-color="#F97316" />
                <stop offset="100%" stop-color="#EC4899" />
              </linearGradient>
            </defs>
            <circle cx="50" cy="50" r="41" stroke="url(#sr-hero-ring)" stroke-width="3.75" />
            <circle cx="50" cy="50" r="28.5" stroke="#0EA5E9" stroke-width="2.4" stroke-dasharray="6 5" stroke-opacity="0.72" />
            <circle cx="50" cy="50" r="16.5" stroke="#10B981" stroke-width="2.4" stroke-opacity="0.88" />
            <g class="skyradar-sweep">
              <path d="M50 50 L79 21 A40.5 40.5 0 0 1 89.5 50 Z" fill="url(#sr-hero-sweep)" />
              <line x1="50" y1="50" x2="79" y2="21" stroke="#0284C7" stroke-width="2.2" stroke-linecap="round" />
            </g>
            <path d="M50 7V19M50 81V93M7 50H19M81 50H93" stroke="#6366F1" stroke-width="2.4" stroke-linecap="round" stroke-opacity="0.6" />
            <circle cx="50" cy="50" r="7" fill="url(#sr-hero-core)" />
            <circle cx="71" cy="30" r="4.6" fill="#F59E0B" stroke="#FFFFFF" stroke-width="1.6" />
          </svg>
        </div>

        <span class="brand-display">SkyRadar</span>
        <span class="brand-subtitle">
          Website Accessibility, Security &amp; Performance Checker
        </span>
      </div>
    </div>
  `
})
export class FresnelLogoComponent {
  readonly auditService = inject(AuditService);
  readonly layout = input<'stacked' | 'horizontal'>('stacked');
  readonly isHorizontal = computed(() => this.layout() === 'horizontal');
  readonly lore = computed(() => this.auditService.lore());
}
