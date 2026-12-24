import { ChangeDetectionStrategy, ChangeDetectorRef, Component, DestroyRef, Input, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { finalize } from 'rxjs';
import { TranslateModule } from '@ngx-translate/core';

import type { IDashboardV2Performance } from '../../models/IDashboardV2';
import { analyzeAsics, AsicAnalysis, AsicAnalysisRow, expectedAsicCount } from './tiles/modern-metrics';

@Component({
  selector: 'app-modern-asic-analysis',
  standalone: true,
  imports: [CommonModule, TranslateModule],
  templateUrl: './modern-asic-analysis.component.html',
  styleUrls: ['./modern-asic-analysis.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ModernAsicAnalysisComponent {
  public analysis: AsicAnalysis = { chips: [], totalErrorPct: null };

  // One percentage point marks the visual warning color; it is not a mining limit.
  public readonly errorHighlightPct = 1;

  private readonly http = inject(HttpClient);
  private readonly cdr = inject(ChangeDetectorRef);
  private readonly destroyRef = inject(DestroyRef);
  public mask: number | null = null;
  public counterFresh: boolean[] | undefined;
  public busy = false;
  public message = '';

  @Input() set performance(value: IDashboardV2Performance) {
    this.analysis = analyzeAsics(value);
    this.counterFresh = value.testCounterFresh;
    if (!this.busy) {
      this.mask = value.asicCount === 4 && Number.isInteger(value.testAsicMask) &&
        value.testAsicMask! >= 1 && value.testAsicMask! <= 15 ? value.testAsicMask! : null;
    }
  }

  public get requestedCount(): number {
    return expectedAsicCount({ asicCount: 4, testAsicMask: this.mask ?? undefined });
  }

  public requested(index: number): boolean {
    return this.mask !== null && (this.mask & (1 << (index - 1))) !== 0;
  }

  public toggleDisabled(index: number): boolean {
    return this.mask === null || this.busy || (this.requestedCount === 1 && this.requested(index));
  }

  public toggle(index: number, event: Event): void {
    const checkbox = event.target as HTMLInputElement;
    const enabled = checkbox.checked;
    // Do not display a changed request until the miner has accepted it.
    checkbox.checked = this.requested(index);
    if (this.toggleDisabled(index) || index < 1 || index > 4) return;
    this.busy = true;
    this.message = '';
    this.http.post<{ ok: boolean; testAsicMask: number }>('/api/v2/dashboard', {
      asicIndex: index - 1, enabled,
    }).pipe(
      takeUntilDestroyed(this.destroyRef),
      finalize(() => { this.busy = false; this.cdr.markForCheck(); }),
    ).subscribe({
      next: reply => {
        if (reply.ok && Number.isInteger(reply.testAsicMask) && reply.testAsicMask >= 1 && reply.testAsicMask <= 15) {
          this.mask = reply.testAsicMask;
          this.message = 'Command sent – check measured hashrate.';
        } else {
          this.message = 'ASIC test request was not accepted.';
        }
        this.cdr.markForCheck();
      },
      error: error => {
        this.message = error.status === 401 ? 'Authentication required. Sign in and retry.' :
          'ASIC test request failed. Check miner state.';
        this.cdr.markForCheck();
      },
    });
  }

  public trackByChip(_index: number, chip: AsicAnalysisRow): number {
    return chip.index;
  }
}
