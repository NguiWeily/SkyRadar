import { DestroyRef, Injectable, computed, inject, signal } from '@angular/core';
import { AuditService } from './audit.service';

export interface DemoTourChapter {
  id: string;
  index: number;
  startSec: number;
  durationSec: number;
  phaseLabel: string;
  title: string;
  voiceScript: string;
}

export const DEMO_TOUR_TOTAL_SEC = 180;

export const DEMO_TOUR_CHAPTERS: DemoTourChapter[] = [
  {
    id: 'ch-1-launch',
    index: 0,
    startSec: 0,
    durationSec: 15,
    phaseLabel: 'Run 1 · Static Audit',
    title: 'Launching static repository audit',
    voiceScript:
      'Welcome to the SkyRadar three-minute guided demo. I am starting a read-only static audit of the Lumina web app repository, inspecting templates, stylesheets, and routing without running any servers or build scripts.'
  },
  {
    id: 'ch-2-a11y-seo',
    index: 1,
    startSec: 15,
    durationSec: 13,
    phaseLabel: 'Run 1 · Accessibility & SEO',
    title: 'Auditing accessibility and SEO',
    voiceScript:
      'First, SkyRadar checks accessibility and search discoverability—scanning for keyboard skip links, route-specific titles, forty-four-pixel touch targets, form labels, OpenGraph metadata, canonical URLs, and structured JSON-LD.'
  },
  {
    id: 'ch-3-perf-sec',
    index: 2,
    startSec: 28,
    durationSec: 14,
    phaseLabel: 'Run 1 · Performance & Security',
    title: 'Auditing performance, best practices, and security',
    voiceScript:
      'Next, it analyzes Core Web Vitals, content security policies, passive scroll listeners, and lightweight web security patterns such as DOM XSS sinks, exposed keys, and unvalidated redirects.'
  },
  {
    id: 'ch-4-report-overview',
    index: 3,
    startSec: 42,
    durationSec: 14,
    phaseLabel: 'Run 1 · Audit Report',
    title: 'Reviewing the 22 atomic commits & security check',
    voiceScript:
      'The first audit pass is complete. Here is the interactive report showing five improved categories, our six-control OWASP Web Application Security Check matrix, and twenty-two self-contained git commits.'
  },
  {
    id: 'ch-5-diffs',
    index: 4,
    startSec: 56,
    durationSec: 15,
    phaseLabel: 'Run 1 · Code Diffs',
    title: 'Inspecting accessibility and performance diffs',
    voiceScript:
      'Let us inspect specific diffs. In Accessibility, SkyRadar adds a keyboard skip-to-main-content link. In Performance, it adds fetchpriority high and explicit image dimensions to accelerate Largest Contentful Paint and prevent layout shift.'
  },
  {
    id: 'ch-6-security',
    index: 5,
    startSec: 71,
    durationSec: 15,
    phaseLabel: 'Run 1 · Security Check',
    title: 'Reviewing the 6 web security check fixes',
    voiceScript:
      'In the Web Application Security Check, SkyRadar scans six OWASP controls—eliminating bypassSecurityTrustHtml XSS sinks, hardcoded client tokens, open redirects, unsafe javascript links, missing clickjacking headers, and insecure cookie flags.'
  },
  {
    id: 'ch-7-pr-run1',
    index: 6,
    startSec: 86,
    durationSec: 16,
    phaseLabel: 'Run 1 · Pull Request',
    title: 'Generating the 1-click terminal pull request',
    voiceScript:
      'With our commits selected, we can download a standard git patch or generate a one-click terminal command. Running this command applies every commit with git am and opens a pull request using your local credentials.'
  },
  {
    id: 'ch-8-lhr-upload',
    index: 7,
    startSec: 102,
    durationSec: 14,
    phaseLabel: 'Run 2 · SkyRadar JSON',
    title: 'Loading a SkyRadar Audit Result JSON report',
    voiceScript:
      'Now let us start Run Two. By loading a SkyRadar Audit Result JSON report, SkyRadar correlates actual failing audits, metric savings, DOM selectors, and template security checks directly against the repository source code.'
  },
  {
    id: 'ch-9-lhr-scan',
    index: 8,
    startSec: 116,
    durationSec: 20,
    phaseLabel: 'Run 2 · Selector & Security Mapping',
    title: 'Correlating failing selectors and security sinks',
    voiceScript:
      'Security Check stays active in Run Two alongside Performance, Accessibility, Best practices, and SEO. SkyRadar maps failing selectors, render-blocking stylesheets, low-contrast footer text, DOM XSS sinks, and open redirects back to exact source files.'
  },
  {
    id: 'ch-10-lhr-report',
    index: 9,
    startSec: 136,
    durationSec: 18,
    phaseLabel: 'Run 2 · Audit & Security Report',
    title: 'Inspecting targeted JSON and security fixes',
    voiceScript:
      'Run Two is ready across all five pillars, including the Security Check matrix. Each commit card shows the exact category, rule, and target node—from serving AVIF hero media to sanitizing dynamic innerHTML template sinks.'
  },
  {
    id: 'ch-11-lhr-pr',
    index: 10,
    startSec: 154,
    durationSec: 14,
    phaseLabel: 'Run 2 · Audit Pull Request',
    title: 'Preparing the targeted JSON pull request',
    voiceScript:
      'Just like Run One, all targeted Run Two performance, accessibility, SEO, and security check fixes are bundled into a clean branch and pull request command, ready to verify locally.'
  },
  {
    id: 'ch-12-complete',
    index: 11,
    startSec: 168,
    durationSec: 12,
    phaseLabel: 'Tour Complete',
    title: 'Demo complete — ready to explore',
    voiceScript:
      'That completes our three-minute SkyRadar walkthrough. Feel free to inspect any commit diff, download a patch, or enter your own GitHub repository URL to begin.'
  }
];

const DEMO_REPO_URL = 'https://github.com/skyradar-sandbox/lumina-web-app';

@Injectable({
  providedIn: 'root'
})
export class DemoTourService {
  private readonly audit = inject(AuditService);
  private readonly destroyRef = inject(DestroyRef);

  private tickTimer: ReturnType<typeof setInterval> | null = null;
  private lastTickMs = 0;
  private elapsedMs = 0;
  private subStepFlags = new Set<string>();
  private speechGeneration = 0;
  private selectedVoice: SpeechSynthesisVoice | null = null;

  readonly chapters = DEMO_TOUR_CHAPTERS;
  readonly totalDurationSec = DEMO_TOUR_TOTAL_SEC;

  readonly isActive = signal<boolean>(false);
  readonly isPaused = signal<boolean>(false);
  readonly isMuted = signal<boolean>(false);
  readonly isSpeaking = signal<boolean>(false);
  readonly isCompleted = signal<boolean>(false);
  readonly elapsedSec = signal<number>(0);
  readonly currentChapterIndex = signal<number>(0);

  readonly speechSupported = signal<boolean>(
    typeof window !== 'undefined' && 'speechSynthesis' in window
  );

  readonly currentChapter = computed<DemoTourChapter>(
    () => this.chapters[this.currentChapterIndex()] ?? this.chapters[0]
  );

  readonly progressPercent = computed<number>(() => {
    const pct = (this.elapsedSec() / this.totalDurationSec) * 100;
    return Math.max(0, Math.min(100, pct));
  });

  readonly formattedElapsed = computed<string>(() => this.formatSeconds(this.elapsedSec()));
  readonly formattedTotal = computed<string>(() => this.formatSeconds(this.totalDurationSec));

  constructor() {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      this.pickBestVoice();
      window.speechSynthesis.addEventListener?.('voiceschanged', this.onVoicesChanged);
    }

    this.destroyRef.onDestroy(() => {
      this.stopDemo();
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.removeEventListener?.('voiceschanged', this.onVoicesChanged);
      }
    });
  }

  private readonly onVoicesChanged = (): void => {
    this.pickBestVoice();
  };

  private pickBestVoice(): void {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    const voices = window.speechSynthesis.getVoices();
    if (!voices || voices.length === 0) return;

    const scoreVoice = (v: SpeechSynthesisVoice): number => {
      const lang = (v.lang || '').toLowerCase();
      const name = (v.name || '').toLowerCase();
      let score = 0;
      if (lang.startsWith('en-us')) score += 40;
      else if (lang.startsWith('en-gb')) score += 35;
      else if (lang.startsWith('en')) score += 25;
      else return -1;

      if (name.includes('natural') || name.includes('neural')) score += 30;
      if (name.includes('google us english')) score += 28;
      if (name.includes('google')) score += 20;
      if (name.includes('samantha') || name.includes('aria') || name.includes('jenny') || name.includes('daniel')) {
        score += 18;
      }
      if (v.localService) score += 5;
      if (v.default) score += 4;
      return score;
    };

    let best: SpeechSynthesisVoice | null = null;
    let bestScore = -1;
    for (const v of voices) {
      const s = scoreVoice(v);
      if (s > bestScore) {
        bestScore = s;
        best = v;
      }
    }
    this.selectedVoice = best;
  }

  private formatSeconds(totalSec: number): string {
    const clamped = Math.max(0, Math.min(this.totalDurationSec, Math.floor(totalSec)));
    const mins = Math.floor(clamped / 60);
    const secs = clamped % 60;
    return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }

  private lastFocus: 'full' | 'security' = 'full';

  /**
   * Starts the 3-minute guided auto-run demo with voice explanation.
   * Must be invoked directly from a user click handler so browser speech synthesis is unlocked.
   */
  async startDemo(focus: 'full' | 'security' = 'full'): Promise<void> {
    this.clearTimer();
    this.cancelSpeech();
    this.lastFocus = focus;

    const startIdx = focus === 'security' ? 5 : 0;
    const startChapter = this.chapters[startIdx] ?? this.chapters[0];

    this.elapsedMs = startChapter.startSec * 1000;
    this.elapsedSec.set(startChapter.startSec);
    this.currentChapterIndex.set(startIdx);
    this.subStepFlags.clear();
    this.isPaused.set(false);
    this.isCompleted.set(false);
    this.isActive.set(true);
    this.audit.deferAutoStepTransition.set(true);

    // Speak synchronously inside the click gesture so browser audio permission is granted immediately
    this.speakChapter(startChapter);

    this.lastTickMs = Date.now();
    this.tickTimer = setInterval(() => this.onTick(), 150);

    await this.audit.startAudit(
      DEMO_REPO_URL,
      'demo',
      focus === 'security' ? 500 : 41000,
      'all'
    );

    if (focus === 'security') {
      await this.executeChapterEntry(startChapter, true);
    }
  }

  async replayDemo(): Promise<void> {
    await this.startDemo(this.lastFocus);
  }

  stopDemo(): void {
    this.clearTimer();
    this.cancelSpeech();
    this.audit.deferAutoStepTransition.set(false);
    this.isActive.set(false);
    this.isPaused.set(false);
    this.isSpeaking.set(false);
    this.isCompleted.set(false);
  }

  togglePause(): void {
    if (!this.isActive()) return;
    if (this.isCompleted()) {
      void this.replayDemo();
      return;
    }

    const nextPaused = !this.isPaused();
    this.isPaused.set(nextPaused);
    if (nextPaused) {
      this.cancelSpeech();
    } else {
      this.lastTickMs = Date.now();
      this.speakChapter(this.currentChapter());
    }
  }

  toggleMute(): void {
    const nextMuted = !this.isMuted();
    this.isMuted.set(nextMuted);
    if (nextMuted) {
      this.cancelSpeech();
    } else if (this.isActive() && !this.isPaused() && !this.isCompleted()) {
      this.speakChapter(this.currentChapter());
    }
  }

  async nextChapter(): Promise<void> {
    if (!this.isActive()) return;
    const nextIdx = Math.min(this.chapters.length - 1, this.currentChapterIndex() + 1);
    await this.goToChapter(nextIdx);
  }

  async previousChapter(): Promise<void> {
    if (!this.isActive()) return;
    const prevIdx = Math.max(0, this.currentChapterIndex() - 1);
    await this.goToChapter(prevIdx);
  }

  async goToChapter(index: number): Promise<void> {
    if (!this.isActive()) return;
    const clampedIdx = Math.max(0, Math.min(this.chapters.length - 1, index));
    const chapter = this.chapters[clampedIdx];

    this.elapsedMs = chapter.startSec * 1000;
    this.elapsedSec.set(chapter.startSec);
    this.currentChapterIndex.set(clampedIdx);
    this.subStepFlags.clear();
    this.isCompleted.set(false);
    this.lastTickMs = Date.now();

    if (!this.tickTimer) {
      this.tickTimer = setInterval(() => this.onTick(), 150);
    }

    if (!this.isPaused()) {
      this.speakChapter(chapter);
    } else {
      this.cancelSpeech();
    }

    await this.executeChapterEntry(chapter, true);
  }

  private clearTimer(): void {
    if (this.tickTimer) {
      clearInterval(this.tickTimer);
      this.tickTimer = null;
    }
  }

  private cancelSpeech(): void {
    this.speechGeneration++;
    this.isSpeaking.set(false);
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // ignore speech synthesis cancellation errors
      }
    }
  }

  private speakChapter(chapter: DemoTourChapter): void {
    this.cancelSpeech();
    if (this.isMuted() || !this.speechSupported()) return;
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;

    this.pickBestVoice();
    const gen = this.speechGeneration;
    const utterance = new SpeechSynthesisUtterance(chapter.voiceScript);
    if (this.selectedVoice) {
      utterance.voice = this.selectedVoice;
    }
    utterance.lang = this.selectedVoice?.lang || 'en-US';
    utterance.rate = 1.02;
    utterance.pitch = 1.0;
    utterance.volume = 1.0;

    utterance.onstart = () => {
      if (this.speechGeneration === gen) {
        this.isSpeaking.set(true);
      }
    };
    utterance.onend = () => {
      if (this.speechGeneration === gen) {
        this.isSpeaking.set(false);
      }
    };
    utterance.onerror = () => {
      if (this.speechGeneration === gen) {
        this.isSpeaking.set(false);
      }
    };

    try {
      this.isSpeaking.set(true);
      window.speechSynthesis.speak(utterance);
    } catch {
      this.isSpeaking.set(false);
    }
  }

  private onTick(): void {
    if (!this.isActive() || this.isPaused() || this.isCompleted()) return;

    const now = Date.now();
    const delta = Math.max(0, Math.min(1000, now - this.lastTickMs));
    this.lastTickMs = now;
    this.elapsedMs = Math.min(this.totalDurationSec * 1000, this.elapsedMs + delta);

    const sec = this.elapsedMs / 1000;
    this.elapsedSec.set(Math.floor(sec));

    // Find active chapter for current elapsed time
    let targetIdx = this.chapters.length - 1;
    for (let i = 0; i < this.chapters.length; i++) {
      const ch = this.chapters[i];
      if (sec >= ch.startSec && sec < ch.startSec + ch.durationSec) {
        targetIdx = i;
        break;
      }
    }

    if (targetIdx !== this.currentChapterIndex()) {
      const nextChapter = this.chapters[targetIdx];
      this.currentChapterIndex.set(targetIdx);
      this.speakChapter(nextChapter);
      void this.executeChapterEntry(nextChapter, false);
    } else {
      this.runChapterSubActions(this.chapters[targetIdx], sec - this.chapters[targetIdx].startSec);
    }

    if (sec >= this.totalDurationSec) {
      this.isCompleted.set(true);
      this.clearTimer();
      this.audit.deferAutoStepTransition.set(false);
    }
  }

  private runChapterSubActions(chapter: DemoTourChapter, offsetSec: number): void {
    if (chapter.id === 'ch-5-diffs' && offsetSec >= 7.5 && !this.subStepFlags.has('ch5-perf')) {
      this.subStepFlags.add('ch5-perf');
      this.audit.setCategoryFilter('performance');
      this.audit.expandOnlyDiff('commit-perf-1');
    }

    if (chapter.id === 'ch-6-security' && offsetSec >= 5.5 && !this.subStepFlags.has('ch6-sec2')) {
      this.subStepFlags.add('ch6-sec2');
      this.audit.expandOnlyDiff('commit-sec-2');
    }

    if (chapter.id === 'ch-6-security' && offsetSec >= 10.5 && !this.subStepFlags.has('ch6-sec5')) {
      this.subStepFlags.add('ch6-sec5');
      this.audit.expandOnlyDiff('commit-sec-5');
    }

    if (chapter.id === 'ch-7-pr-run1' && offsetSec >= 8.5 && !this.subStepFlags.has('ch7-short')) {
      this.subStepFlags.add('ch7-short');
      this.audit.prCliMode.set('short');
    }

    if (chapter.id === 'ch-10-lhr-report' && offsetSec >= 6.5 && !this.subStepFlags.has('ch10-a11y')) {
      this.subStepFlags.add('ch10-a11y');
      this.audit.setCategoryFilter('accessibility');
      this.audit.expandOnlyDiff('lhr-commit-4');
    }

    if (chapter.id === 'ch-10-lhr-report' && offsetSec >= 12.5 && !this.subStepFlags.has('ch10-sec')) {
      this.subStepFlags.add('ch10-sec');
      this.audit.setCategoryFilter('security');
      this.audit.expandOnlyDiff('lhr-commit-9');
    }
  }

  private async ensureRun1ReportReady(isManualJump: boolean): Promise<void> {
    const sess = this.audit.session();
    if (!sess || sess.runPhase === 'lhr') {
      await this.audit.startAudit(DEMO_REPO_URL, 'demo', isManualJump ? 500 : 41000, 'all');
    }
    await this.audit.fastForwardAndShowReport();
  }

  private async ensureRun2ReportReady(): Promise<void> {
    const sess = this.audit.session();
    if (!sess || sess.runPhase !== 'lhr') {
      this.audit.loadSampleLhrJson();
      await this.audit.startLhrAudit(500);
    }
    await this.audit.fastForwardAndShowReport();
  }

  private async executeChapterEntry(chapter: DemoTourChapter, isManualJump: boolean): Promise<void> {
    try {
      switch (chapter.id) {
        case 'ch-1-launch':
        case 'ch-2-a11y-seo':
        case 'ch-3-perf-sec': {
          const sess = this.audit.session();
          if (isManualJump && (!sess || sess.runPhase !== 'static' || this.audit.step() !== 2)) {
            await this.audit.startAudit(DEMO_REPO_URL, 'demo', 41000, 'all');
          }
          break;
        }

        case 'ch-4-report-overview': {
          await this.ensureRun1ReportReady(isManualJump);
          this.audit.setCategoryFilter('all');
          this.audit.expandOnlyDiff(null);
          break;
        }

        case 'ch-5-diffs': {
          await this.ensureRun1ReportReady(isManualJump);
          this.audit.setCategoryFilter('accessibility');
          this.audit.expandOnlyDiff('commit-a11y-1');
          break;
        }

        case 'ch-6-security': {
          await this.ensureRun1ReportReady(isManualJump);
          this.audit.setCategoryFilter('security');
          this.audit.expandOnlyDiff('commit-sec-1');
          break;
        }

        case 'ch-7-pr-run1': {
          await this.ensureRun1ReportReady(isManualJump);
          this.audit.setCategoryFilter('all');
          this.audit.selectAllCommits();
          await this.audit.createPullRequest();
          this.audit.prCliMode.set('inline');
          break;
        }

        case 'ch-8-lhr-upload': {
          if (!this.audit.session()) {
            await this.ensureRun1ReportReady(true);
          }
          this.audit.loadSampleLhrJson();
          this.audit.openLighthouseJsonStep();
          break;
        }

        case 'ch-9-lhr-scan': {
          if (!this.audit.session()) {
            await this.ensureRun1ReportReady(true);
          }
          this.audit.loadSampleLhrJson();
          await this.audit.startLhrAudit(19000);
          break;
        }

        case 'ch-10-lhr-report': {
          await this.ensureRun2ReportReady();
          this.audit.setCategoryFilter('all');
          this.audit.expandOnlyDiff('lhr-commit-1');
          break;
        }

        case 'ch-11-lhr-pr': {
          await this.ensureRun2ReportReady();
          this.audit.setCategoryFilter('all');
          this.audit.selectAllCommits();
          await this.audit.createPullRequest();
          this.audit.prCliMode.set('inline');
          break;
        }

        case 'ch-12-complete': {
          await this.ensureRun2ReportReady();
          this.audit.setCategoryFilter('all');
          this.audit.expandOnlyDiff('lhr-commit-1');
          break;
        }
      }
    } catch (err) {
      console.error('Demo tour chapter transition error:', err);
    }
  }
}
