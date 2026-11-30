import { describe, expect, it } from 'vitest';
import { History } from './history';

describe('History', () => {
  it('undoes and redoes steps', () => {
    const h = new History('a');
    h.apply('b');
    h.apply('c');
    expect(h.undo()).toBe(true);
    expect(h.present).toBe('b');
    expect(h.redo()).toBe(true);
    expect(h.present).toBe('c');
    h.undo();
    h.apply('d'); // a new step drops the redo branch
    expect(h.canRedo).toBe(false);
    h.undo();
    h.undo();
    expect(h.present).toBe('a');
    expect(h.undo()).toBe(false);
  });

  it('records a whole gesture as one step', () => {
    const h = new History(0);
    h.begin();
    h.preview(1);
    h.preview(2);
    h.preview(3);
    expect(h.end()).toBe(true);
    expect(h.present).toBe(3);
    h.undo();
    expect(h.present).toBe(0);
  });

  it('records nothing for a gesture that changed nothing, and can cancel', () => {
    const h = new History(0);
    h.begin();
    expect(h.end()).toBe(false);
    expect(h.canUndo).toBe(false);
    h.begin();
    h.preview(5);
    h.cancel();
    expect(h.present).toBe(0);
    expect(h.canUndo).toBe(false);
  });

  it('merges quick steps with the same coalesce key', () => {
    let now = 0;
    const h = new History('', 300, () => now);
    h.apply('T', 'title');
    now += 200;
    h.apply('Ti', 'title');
    now += 200;
    h.apply('Tit', 'title');
    now += 5000;
    h.apply('Title', 'title'); // too late to merge
    h.undo();
    expect(h.present).toBe('Tit');
    h.undo();
    expect(h.present).toBe('');
  });
});
