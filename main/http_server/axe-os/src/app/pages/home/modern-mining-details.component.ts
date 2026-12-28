import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, Input } from '@angular/core';
import { TranslateModule } from '@ngx-translate/core';
import type { IDashboardV2 } from '../../models/IDashboardV2';
import { MiningPoolView, miningPoolViews, RecentShareView } from './tiles/mining-details';
import { PipesModule } from '../../pipes/pipes.module';

@Component({
  selector: 'app-modern-mining-details',
  standalone: true,
  imports: [CommonModule, TranslateModule, PipesModule],
  templateUrl: './modern-mining-details.component.html',
  styleUrls: ['./modern-mining-details.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ModernMiningDetailsComponent {
  pools: MiningPoolView[] = [];
  @Input() set dashboard(info: IDashboardV2) {
    this.pools = miningPoolViews(info);
  }
  trackPool(_index: number, item: MiningPoolView): number { return item.index; }
  trackRecentShare(_index: number, item: RecentShareView): number { return item.verified; }
}
