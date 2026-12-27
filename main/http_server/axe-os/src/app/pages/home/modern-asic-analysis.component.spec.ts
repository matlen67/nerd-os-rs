import { ComponentFixture, TestBed } from '@angular/core/testing';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import type { IDashboardV2Performance } from '../../models/IDashboardV2';
import { ModernAsicAnalysisComponent } from './modern-asic-analysis.component';

describe('ModernAsicAnalysisComponent', () => {
  let fixture: ComponentFixture<ModernAsicAnalysisComponent>;
  const hint = 'Unreliable ASIC readings. Core voltage may be too low.';

  function showReading(chips: IDashboardV2Performance['chips']): void {
    fixture.componentRef.setInput('performance', {
      asicCount: 1, frequency: 240, smallCoreCount: 2040, chips,
    });
    fixture.detectChanges();
  }

  function note(): HTMLElement | null {
    return fixture.nativeElement.querySelector('.modern-asic__note');
  }

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [ModernAsicAnalysisComponent, TranslateModule.forRoot()],
    }).compileComponents();
    const translate = TestBed.inject(TranslateService);
    translate.setTranslation('en', { HOME: { ASIC_UNRELIABLE_VOLTAGE_HINT: hint } });
    translate.setDefaultLang('en');
    fixture = TestBed.createComponent(ModernAsicAnalysisComponent);
  });

  it('shows the voltage hint below the footer when a counter is implausible', () => {
    showReading([{ hashRate: 342.7, errorHashRate: 202548.9 }]);
    expect(note()?.textContent?.trim()).toBe(hint);
    expect(note()?.previousElementSibling?.classList.contains('modern-asic__footer')).toBeTrue();
    expect(fixture.nativeElement.querySelector('.modern-asic__error').textContent).toContain('— !');
  });

  it('removes the hint when the next sample is plausible, even with high errors', () => {
    showReading([{ hashRate: 342.7, errorHashRate: 202548.9 }]);
    expect(note()).not.toBeNull();
    showReading([{ hashRate: 200, errorHashRate: 200 }]);
    expect(note()).toBeNull();
    expect(fixture.nativeElement.querySelector('.modern-asic__error').textContent).toContain('50.00 %');
  });

  it('does not show the hint when counter data is missing', () => {
    showReading(undefined);
    expect(note()).toBeNull();
  });
});
