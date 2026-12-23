import { create } from "zustand";
import { persist } from "zustand/middleware";
import { builtInPresets } from "./builtin";
import { isPreset, type Preset } from "./preset";
import { createSavedList, fromFile, toFile } from "./saved-list";

const list = createSavedList<Preset>("video-presets", isPreset);
export const useMyPresets = list.useList;
export const addMyPreset = list.add;
export const removeMyPreset = list.remove;
export const presetFile = (preset: Preset) => toFile("video-preset", preset, preset.effects.map((effect) => effect.type));
export const readPresetFile = (text: string) => fromFile("video-preset", text, isPreset);

export const findPreset = (id: string): Preset | undefined => [...builtInPresets().flatMap(({ presets }) => presets), ...useMyPresets.getState().items].find((preset) => preset.id === id);

/** 별표를 단 효과와 프리셋, 접어 둔 폴더 */
export const useEffectsPanelStore = create<{ favorites: string[]; closed: string[]; toggle: (list: "favorites" | "closed", id: string) => void }>()(
	persist(
		(set) => ({
			favorites: [],
			closed: [],
			toggle: (key, id) => set((state) => ({ [key]: state[key].includes(id) ? state[key].filter((item) => item !== id) : [...state[key], id] })),
		}),
		{ name: "video-effects-panel" },
	),
);
