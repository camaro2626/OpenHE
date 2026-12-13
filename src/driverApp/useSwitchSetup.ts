/**
 * The board's per-key switches as OpenAula switch options, shared by the
 * Switch Selector and the actuation pages (so the travel picture shows the
 * selected key's switch).
 */

import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  SWITCH_IMAGES,
  setRuntimeSwitchOptions,
  type SwitchOption,
  type SwitchTone
} from '../app/switchAssets';
import type { KeyboardDriver, SwitchCatalogEntry, SwitchSetup } from '../drivers/types';
// the UFO's manufacturer renders, shine toned down (see README, Credits)
import ufoFront from '../assets/switches/gravastar-ufo-front.webp';
import ufoTop from '../assets/switches/gravastar-ufo-top.webp';
// Wootility's renders (see README, Credits): a still, a top view and a
// 41-frame press for each
import gateronJadeFront from '../assets/switches/wooting/gateron-jade-front.webp';
import gateronJadeTop from '../assets/switches/wooting/gateron-jade-top.webp';
import gateronJadeSide from '../assets/switches/wooting/gateron-jade-side.webp';
import gateronJadeProFront from '../assets/switches/wooting/gateron-jade-pro-front.webp';
import gateronJadeProTop from '../assets/switches/wooting/gateron-jade-pro-top.webp';
import gateronJadeProSide from '../assets/switches/wooting/gateron-jade-pro-side.webp';
import gateronJadeGamingFront from '../assets/switches/wooting/gateron-jade-gaming-front.webp';
import gateronJadeGamingTop from '../assets/switches/wooting/gateron-jade-gaming-top.webp';
import gateronJadeGamingSide from '../assets/switches/wooting/gateron-jade-gaming-side.webp';
import gateronJadeEmeraldFront from '../assets/switches/wooting/gateron-jade-emerald-front.webp';
import gateronJadeEmeraldTop from '../assets/switches/wooting/gateron-jade-emerald-top.webp';
import gateronJadeEmeraldSide from '../assets/switches/wooting/gateron-jade-emerald-side.webp';
import ttcKomFront from '../assets/switches/wooting/ttc-kom-front.webp';
import ttcKomTop from '../assets/switches/wooting/ttc-kom-top.webp';
import ttcKomSide from '../assets/switches/wooting/ttc-kom-side.webp';
import ttcKomPomFront from '../assets/switches/wooting/ttc-kom-pom-front.webp';
import ttcKomPomTop from '../assets/switches/wooting/ttc-kom-pom-top.webp';
import ttcKomPomSide from '../assets/switches/wooting/ttc-kom-pom-side.webp';
import ttcKomRgbFront from '../assets/switches/wooting/ttc-kom-rgb-front.webp';
import ttcKomRgbTop from '../assets/switches/wooting/ttc-kom-rgb-top.webp';
import ttcKomRgbSide from '../assets/switches/wooting/ttc-kom-rgb-side.webp';
import owlabTiFront from '../assets/switches/wooting/owlab-ti-front.webp';
import owlabTiTop from '../assets/switches/wooting/owlab-ti-top.webp';
import owlabTiSide from '../assets/switches/wooting/owlab-ti-side.webp';
import urIceUltraFront from '../assets/switches/wooting/ur-ice-ultra-front.webp';
import urIceUltraTop from '../assets/switches/wooting/ur-ice-ultra-top.webp';
import urIceUltraSide from '../assets/switches/wooting/ur-ice-ultra-side.webp';
import type { HeroDeviceModelId } from '../keyboard/devices';

type Pictures = {
  front?: string;
  top?: string;
  simProfile?: string;
  sideFrames?: { src: string; count: number };
};
const openAula = (tone: string): Pictures => ({
  ...(SWITCH_IMAGES[tone as SwitchTone] ?? {}),
  simProfile: tone
});

/** A switch with a pre-rendered press (41 frames, rest to bottom-out). */
const rendered = (front: string, top: string, side: string): Pictures => ({
  front,
  top,
  sideFrames: { src: side, count: 41 }
});
const W = {
  gateronJade: rendered(gateronJadeFront, gateronJadeTop, gateronJadeSide),
  gateronJadePro: rendered(gateronJadeProFront, gateronJadeProTop, gateronJadeProSide),
  gateronJadeGaming: rendered(gateronJadeGamingFront, gateronJadeGamingTop, gateronJadeGamingSide),
  gateronJadeEmerald: rendered(
    gateronJadeEmeraldFront,
    gateronJadeEmeraldTop,
    gateronJadeEmeraldSide
  ),
  ttcKom: rendered(ttcKomFront, ttcKomTop, ttcKomSide),
  ttcKomPom: rendered(ttcKomPomFront, ttcKomPomTop, ttcKomPomSide),
  ttcKomRgb: rendered(ttcKomRgbFront, ttcKomRgbTop, ttcKomRgbSide),
  owlabTi: rendered(owlabTiFront, owlabTiTop, owlabTiSide),
  // Wootility's UR Ice Ultra, which Gateron's Jade Air and Jade Max look like
  urIceUltra: rendered(urIceUltraFront, urIceUltraTop, urIceUltraSide)
};

/**
 * Recolours of Wootility's renders (scripts/switch-strip-recolor.py): each
 * recipe has a press strip, a still and a top view under wooting/recolor.
 */
const RECOLOURED = import.meta.glob('../assets/switches/wooting/recolor/*.webp', {
  eager: true,
  query: '?url',
  import: 'default'
}) as Record<string, string>;
const recoloured = (recipe: string): Pictures => {
  const file = (view: string) =>
    RECOLOURED[`../assets/switches/wooting/recolor/${recipe}-${view}.webp`];
  return rendered(file('front'), file('top'), file('side'));
};

/** Sparklink catalog ids (axisV2Id) with a recoloured render. */
const BY_SPARKLINK_ID: Record<number, string> = {
  12608: 'skyline',
  13472: 'skyline',
  13264: 'siren',
  12736: 'chixiao',
  12432: 'ur-ice-magnetic',
  12720: 'purple-star',
  12704: 'azure-sky-pro',
  14608: 'yaoguang',
  13681: 'xueyao-snow',
  13665: 'bingyao',
  13184: 'sakura-clarity',
  13168: 'dark-jade',
  13152: 'hunyuan',
  13136: 'zhuohua',
  13120: 'ultra-rgb',
  13104: 'ultra-magnetic-pro',
  13088: 'ultra-magnetic-pro',
  14544: 'wukong',
  12464: 'wukong',
  12512: 'pink-emperor',
  4176: 'yujingzi',
  4560: 'pink-jade',
  4544: 'pink-jade',
  4368: 'pink-jade',
  4528: 'genty-silent',
  4432: 'dual-rail-orange',
  4416: 'dual-rail-white',
  4400: 'xuanwu',
  8464: 'elf-king',
  4256: 'spark',
  4192: 'green-dragon',
  4272: 'purple-dragon',
  4288: 'red-dragon',
  4208: 'apollo',
  8400: 'soldier-king',
  8416: 'soldier-king-pro',
  8432: 'lingxue',
  8448: 'dragon-lord',
  8480: 'taie-sword',
  8288: 'love-magneto',
  8304: 'purple-heart-magneto',
  8320: 'sacred-heart-magneto',
  8336: 'sun-god',
  8256: 'green-snake',
  8272: 'white-snake'
};

/** The Gravastar UFO's own shape, with its own press animation (switchSim). */
const GRAVASTAR_UFO: Pictures = { front: ufoFront, top: ufoTop, simProfile: 'gravastar-ufo' };

/** Pictures for OpenHE's own switches. */
const OWN_IMAGES: Record<string, Pictures> = {
  'gravastar-ufo': GRAVASTAR_UFO,
  // Skyloong's Crystal Blue looks like Gateron's Jade Gaming
  'skyloong-crystal-blue': W.gateronJadeGaming,
  generic: openAula('black'),
  unset: openAula('white')
};
/**
 * Switches known by name: RongYuan's vendor lists and Sparklink's catalog
 * (English names from it). Exact names first; the first match wins.
 */
const BY_NAME: Array<[RegExp, Pictures]> = [
  // Gateron's Jade family
  [/^\s*magnetic jade\s*$/i, W.gateronJade],
  [/^\s*magnetic jade pro\s*$/i, W.gateronJadePro],
  [/^\s*magnetic jade gaming\s*$/i, W.gateronJadeGaming],
  [/^\s*(jade emerald|emerald jade)\s*$/i, W.gateronJadeEmerald],
  [/^\s*(magnetic )?jade (air|max)\s*$/i, W.urIceUltra],
  // TTC KOM (万磁王): sold as "Magneto" on RongYuan boards; the PRO is the
  // white-stem, white-base one and keeps its recolour
  [/^\s*magneto\s*pro\s*$/i, openAula('white')],
  [/^\s*(magneto|magneto king|ttc magnet king)\s*$/i, W.ttcKom],
  [/^\s*(pom magneto king|(all )?pom magnet king( axis)?)\s*$/i, W.ttcKomPom],
  [/^\s*(magneto king rgb|magneto rgb)\s*$/i, W.ttcKomRgb],
  [/^\s*owlab ti\s*$/i, W.owlabTi],
  [/^\s*crystal blue\s*$/i, W.gateronJadeGaming],
  [/^\s*purple star\s*$/i, recoloured('purple-star')],
  // Fuling's vendor list names it "UFO Purple"
  [/\bufo\b/i, GRAVASTAR_UFO],
  // other Jade Pro / Gaming variants: OpenAula's Jade Pro
  [/jade\s*(pro|gaming)/i, openAula('jade-pro')]
];
const ACCENT: Record<string, string> = {
  generic: '#5b6268',
  'gravastar-ufo': '#8b5cf6',
  'skyloong-crystal-blue': '#5fd3bd',
  unset: '#9ba3a8'
};

function imagesFor(c: SwitchCatalogEntry): Pictures {
  const sparklink = /^axis-(\d+)$/.exec(c.id);
  const recipe = sparklink ? BY_SPARKLINK_ID[Number(sparklink[1])] : undefined;
  return (
    (recipe ? recoloured(recipe) : undefined) ??
    OWN_IMAGES[c.id] ??
    BY_NAME.find(([re]) => re.test(c.name))?.[1] ??
    // anything else: the plain clear switch
    openAula('clear')
  );
}

const accentFor = (c: SwitchCatalogEntry) =>
  ACCENT[c.id] ??
  c.color ??
  (/jade/i.test(c.name) ? '#3fbf8f' : /^\s*magneto\s*$/i.test(c.name) ? '#e0222c' : '#9ba3a8');

export const switchOptionId = (catalogId: string) => `drv:${catalogId}` as SwitchTone;
export const catalogIdOf = (optionId: string) => optionId.replace(/^drv:/, '');

export function useSwitchSetup(
  driver: KeyboardDriver,
  model: HeroDeviceModelId,
  /** The profile shown: boards that keep switches per profile (Sparklink) are read again. */
  profile: number | null = null
) {
  const catalog = useMemo(() => driver.switchCatalog?.() ?? [], [driver]);
  const [saved, setSaved] = useState<SwitchSetup | null>(null);
  const [draft, setDraft] = useState<SwitchSetup | null>(null);
  const [error, setError] = useState<string | null>(null);

  const options: SwitchOption[] = useMemo(
    () =>
      catalog.map(c => {
        const tuning = draft?.tuning[c.id];
        const travel = tuning?.travelMm ?? c.travelMm;
        return {
          id: switchOptionId(c.id),
          name: c.name,
          fullName: c.name,
          brand: c.brand,
          accent: accentFor(c),
          note: c.tunable
            ? `${travel.toFixed(2)} mm travel`
            : c.id === 'unset'
              ? 'Left as it is'
              : (c.detail ?? ''),
          travelMm: travel,
          ...imagesFor(c)
        };
      }),
    [catalog, draft]
  );

  // OpenAula's Switch Selector lists switchOptionsForModel(model)
  useEffect(() => {
    setRuntimeSwitchOptions(model, options);
  }, [model, options]);
  useEffect(() => () => setRuntimeSwitchOptions(null), []);

  const reload = useCallback(() => {
    if (!driver.getSwitchSetup || !catalog.length) return;
    setError(null);
    driver
      .getSwitchSetup()
      .then(s => {
        setSaved(s);
        setDraft(structuredClone(s));
      })
      .catch(err => setError(err instanceof Error ? err.message : String(err)));
    // the profile picked in the sidebar is the one the board reads from
  }, [driver, catalog.length, profile]);
  useEffect(reload, [reload]);

  const optionOfKey = useCallback(
    (index: number): SwitchOption | undefined => {
      const id = draft?.keySwitch[index];
      return id ? options.find(o => o.id === switchOptionId(id)) : undefined;
    },
    [draft, options]
  );

  return {
    available: catalog.length > 0 && !!driver.setSwitchSetup,
    catalog,
    options,
    saved,
    draft,
    setDraft,
    setSaved,
    error,
    reload,
    optionOfKey,
    dirty: !!draft && !!saved && JSON.stringify(draft) !== JSON.stringify(saved)
  };
}

export type SwitchSetupState = ReturnType<typeof useSwitchSetup>;

/**
 * Each key's switch travel (driver index) as the board has it saved: a tuned
 * switch's own travel, else the catalog's. Null where the board has no switch
 * list, so the board's travel applies to every key.
 */
export function useSwitchTravel(sw: SwitchSetupState): Array<number | undefined> | null {
  const { saved, catalog } = sw;
  return useMemo(() => {
    if (!saved || !catalog.length) return null;
    const byId = new Map(catalog.map(c => [c.id, c.travelMm]));
    return saved.keySwitch.map(id => saved.tuning[id]?.travelMm ?? byId.get(id));
  }, [saved, catalog]);
}
