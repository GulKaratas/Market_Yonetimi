import { dataMode, isApiMode } from '../config/environment';
import { CATEGORIES } from '../constants';
import {
  loadCachedState,
  loadStoredState,
} from '../store/persistence';
import type { Category } from '../types';
import { foldText } from '../utils/text';
import { apiClient } from './api/apiClient';
import { endpoints } from './api/endpoints';

/**
 * Kategori servisi. Mock modda sabit liste + ürünlerdeki
 * özel kategoriler; API modunda GET /categories.
 */
export const categoryService = {
  /** Kategori adından kararlı bir kimlik türetir (mock eşleştirme). */
  idForName(name: string): string {
    const slug = foldText(name).replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
    return slug ? `cat-${slug}` : 'cat-diger';
  },

  async getAll(): Promise<Category[]> {
    if (isApiMode) {
      return apiClient.get<Category[]>(endpoints.categories());
    }
    const state = (await loadCachedState()) ?? (await loadStoredState());
    const fromProducts = Array.from(
      new Set(state.products.map((p) => p.category).filter(Boolean)),
    );
    const names = Array.from(new Set([...CATEGORIES, ...fromProducts]));
    return names.map((name) => ({ id: this.idForName(name), name }));
  },

  async getById(id: string): Promise<Category | null> {
    if (isApiMode) {
      const all = await apiClient.get<Category[]>(endpoints.categories());
      return all.find((c) => c.id === id) ?? null;
    }
    const all = await this.getAll();
    return all.find((c) => c.id === id) ?? null;
  },

  mode: dataMode,
};