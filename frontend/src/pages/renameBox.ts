import { Shoebox, shoeboxApi } from '../api/client';

// Rename a Box while keeping its current description.
export function renameBox(box: Shoebox, name: string): Promise<Shoebox> {
  return shoeboxApi.updateShoebox(box.id, name, box.description);
}
