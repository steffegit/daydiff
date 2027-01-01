import { describe, expect, it } from 'vitest';
import { translate } from '../src/web/i18n.js';

describe('UI internationalization', () => {
  it('translates interface strings and interpolates values in English and Romanian', () => {
    expect(translate('en', 'nav.review')).toBe('Review');
    expect(translate('ro', 'nav.review')).toBe('Revizuire');
    expect(translate('en', 'threads.selected', { count: 4 })).toBe('4 selected');
    expect(translate('ro', 'threads.selected', { count: 4 })).toBe('4 selectate');
    expect(translate('ro', 'output.audience.daily.label')).toBe('Actualizare zilnică');
    expect(translate('ro', 'output.audience.daily.label')).not.toBe(translate('en', 'output.audience.daily.label'));
    expect(translate('ro', 'activity.tapeHeading', { duration: '2 h 45 min' })).toContain('2 h 45 min');
  });

  it('keeps technical tokens and unknown interpolation values intact', () => {
    const message = translate('ro', 'modal.source.parser', { version: 'text-1.0', records: 5, range: 'missing' });
    expect(message).toContain('text-1.0');
    expect(message).toContain('5');
    expect(translate('ro', 'threads.selected', {})).toContain('{count}');
  });
});
