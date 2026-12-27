import { ChangeDetectionStrategy, Component, Input } from '@angular/core';
import { CommonModule } from '@angular/common';
import { TranslateModule } from '@ngx-translate/core';

import type { IDashboardV2Performance } from '../../models/IDashboardV2';
import { analyzeAsics, AsicAnalysis, AsicAnalysisRow } from './tiles/modern-metrics';

@Component({
  selector: 'app-modern-asic-analysis',
  standalone: true,
  imports: [CommonModule, TranslateModule],
  templateUrl: './modern-asic-analysis.component.html',
  styleUrls: ['./modern-asic-analysis.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ModernAsicAnalysisComponent {
  public analysis: AsicAnalysis = { chips: [], totalErrorPct: null, implausibleCount: 0 };

  // One percentage point marks the visual warning color; it is not a mining limit.
  public readonly errorHighlightPct = 1;

  @Input() set performance(value: IDashboardV2Performance) {
    this.analysis = analyzeAsics(value);
  }

  public trackByChip(_index: number, chip: AsicAnalysisRow): number {
    return chip.index;
  }
}
