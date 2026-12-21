import { afterEach, describe, expect, it, vi } from 'vitest';
import { Shoebox, shoeboxApi } from '../api/client';
import { renameBox } from './renameBox';

const makeBox = (overrides: Partial<Shoebox> = {}): Shoebox => ({
  id: 'box-1',
  name: 'Old name',
  description: 'Summer trip clips',
  ...overrides,
} as Shoebox);

describe('renameBox', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('sends the current description with the new name', async () => {
    const box = makeBox();
    const spy = vi
      .spyOn(shoeboxApi, 'updateShoebox')
      .mockResolvedValue({ ...box, name: 'New name' });

    await renameBox(box, 'New name');

    expect(spy).toHaveBeenCalledTimes(1);
    expect(spy).toHaveBeenCalledWith(box.id, 'New name', box.description);
  });

  it('passes an undefined description through unchanged', async () => {
    const box = makeBox({ id: 'box-2', description: undefined });
    const spy = vi.spyOn(shoeboxApi, 'updateShoebox').mockResolvedValue(box);

    await renameBox(box, 'Other');

    expect(spy).toHaveBeenCalledWith('box-2', 'Other', undefined);
  });
});
