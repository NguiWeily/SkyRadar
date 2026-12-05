import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { DemoTourService } from '../../services/demo-tour.service';

@Component({
  selector: 'app-demo-tour-dock',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (tour.isActive()) {
      <aside class="demo-tour-dock" aria-label="Guided 3-minute demo tour">
        <div class="demo-tour-dock__top">
          <div class="demo-tour-dock__status">
            <span
              class="voice-eq"
              [class.is-speaking]="tour.isSpeaking() && !tour.isMuted() && !tour.isPaused()"
              [class.is-muted]="tour.isMuted() || tour.isPaused()"
              aria-hidden="true"
            >
              <span></span>
              <span></span>
              <span></span>
              <span></span>
            </span>

            <span class="demo-tour-dock__badge">
              @if (tour.isCompleted()) {
                Demo complete
              } @else if (tour.isPaused()) {
                Paused
              } @else if (tour.isMuted()) {
                Voice muted
              } @else {
                Voice narration
              }
            </span>

            <span class="demo-tour-dock__chapter-meta">
              Chapter {{ tour.currentChapterIndex() + 1 }} / {{ tour.chapters.length }} ·
              {{ tour.currentChapter().phaseLabel }}
            </span>
          </div>

          <div class="demo-tour-dock__clock" aria-live="off">
            <span>{{ tour.formattedElapsed() }}</span>
            <span class="demo-tour-dock__clock-sep">/</span>
            <span>{{ tour.formattedTotal() }}</span>
          </div>
        </div>

        <div class="demo-tour-dock__timeline" role="group" aria-label="Demo chapters">
          @for (ch of tour.chapters; track ch.id) {
            <button
              type="button"
              class="demo-tour-segment"
              [class.is-done]="tour.currentChapterIndex() > ch.index || tour.isCompleted()"
              [class.is-current]="tour.currentChapterIndex() === ch.index && !tour.isCompleted()"
              [style.flexGrow]="ch.durationSec"
              [attr.title]="'Chapter ' + (ch.index + 1) + ': ' + ch.title"
              [attr.aria-label]="'Jump to chapter ' + (ch.index + 1) + ': ' + ch.title"
              (click)="tour.goToChapter(ch.index)"
            ></button>
          }
        </div>

        <div class="demo-tour-dock__body">
          <div class="demo-tour-dock__caption-wrap">
            <h2 class="demo-tour-dock__title">{{ tour.currentChapter().title }}</h2>
            <p class="demo-tour-dock__caption" aria-live="polite">
              {{ tour.currentChapter().voiceScript }}
            </p>
          </div>

          <div class="demo-tour-dock__controls">
            <button
              type="button"
              class="demo-ctrl-btn"
              [disabled]="tour.currentChapterIndex() === 0"
              aria-label="Previous demo chapter"
              (click)="tour.previousChapter()"
            >
              Prev
            </button>

            @if (tour.isCompleted()) {
              <button
                type="button"
                class="demo-ctrl-btn demo-ctrl-btn--primary"
                (click)="tour.replayDemo()"
              >
                Replay 3:00
              </button>
            } @else {
              <button
                type="button"
                class="demo-ctrl-btn demo-ctrl-btn--primary"
                (click)="tour.togglePause()"
              >
                {{ tour.isPaused() ? 'Resume' : 'Pause' }}
              </button>
            }

            <button
              type="button"
              class="demo-ctrl-btn"
              [disabled]="tour.currentChapterIndex() >= tour.chapters.length - 1"
              aria-label="Next demo chapter"
              (click)="tour.nextChapter()"
            >
              Next
            </button>

            <button
              type="button"
              class="demo-ctrl-btn"
              [class.is-active]="!tour.isMuted()"
              [attr.aria-pressed]="!tour.isMuted()"
              (click)="tour.toggleMute()"
            >
              {{ tour.isMuted() ? 'Unmute voice' : 'Mute voice' }}
            </button>

            <button
              type="button"
              class="demo-ctrl-btn demo-ctrl-btn--quiet"
              (click)="tour.stopDemo()"
            >
              Exit demo
            </button>
          </div>
        </div>
      </aside>
    }
  `
})
export class DemoTourDockComponent {
  readonly tour = inject(DemoTourService);
}
