import { SelectionActions } from '../app/components/SelectionActions';
import { useI18n } from '../i18n';
import type { Dispatch, SetStateAction } from 'react';
import Hero68Preview from '../components/Hero68Preview';
import type { AdvancedBinding } from '../protocol/hero68/advanced';
import type { HeroDeviceModelId } from '../keyboard/devices';
import { travelLimitsForModel, type TravelLimits } from '../app/helpers';
import type { SwitchOption } from '../app/switchAssets';
import { SwitchSimPreview } from '../app/components/SwitchSimPreview';
import { Toggle } from '../app/components/Toggle';
import { RangeControl } from '../app/components/RangeControl';
import { VerticalRangeControl } from '../app/components/VerticalRangeControl';
import {
  ReleasePointNote,
  ReleasePointSlider,
  type ReleasePointControl
} from '../app/components/ReleasePointSlider';
export interface QuickSettingsPageProps {
  model: HeroDeviceModelId;
  /** Slider limits; OpenAula's defaults for the model when absent. */
  limits?: TravelLimits;
  advancedBindings: AdvancedBinding[];
  selectedKeys: Set<string>;
  toggleKey: (keyId: string) => void;
  onSelectKeys?: (nextKeys: Set<string>) => void;
  quickPreviewMode: 'none' | 'actuation' | 'rapid' | 'deadzone';
  actuationByKey: Record<string, number>;
  rapidPreviewByKey: Record<
    string,
    {
      primary: string;
      secondary?: string;
      active: boolean;
    }
  >;
  deadzonePreviewByKey: Record<
    string,
    {
      top: string;
      bottom: string;
      active: boolean;
    }
  >;
  hasSelection: boolean;
  allSelected: boolean;
  selectAll: () => void;
  discardSelection: () => void;
  selectedSwitch: SwitchOption;
  switchProfileMixed: boolean;
  actuation: number;
  actuationMixed: boolean;
  setActuationForSelection: (value: number) => void;
  rapidTrigger: boolean;
  rapidTriggerMixed: boolean;
  setRapidTriggerForSelection: (value: boolean) => void;
  rapidTriggerControlsEnabled: boolean;
  splitSensitivity: boolean;
  splitSensitivityMixed: boolean;
  setSplitSensitivityForSelection: (value: boolean) => void;
  splitSensitivityControlsEnabled: boolean;
  rapidSensitivity: number;
  rapidSensitivityMixed: boolean;
  setRapidSensitivityForSelection: (value: number) => void;
  pressSensitivity: number;
  pressSensitivityMixed: boolean;
  setPressSensitivityForSelection: (value: number) => void;
  releaseSensitivity: number;
  releaseSensitivityMixed: boolean;
  setReleaseSensitivityForSelection: (value: number) => void;
  deadzoneEnabled: boolean;
  deadzoneEnabledMixed: boolean;
  setDeadzoneEnabledForSelection: (value: boolean) => void;
  deadzoneControlsEnabled: boolean;
  topDeadzone: number;
  topDeadzoneMixed: boolean;
  setTopDeadzoneForSelection: (value: number) => void;
  bottomDeadzone: number;
  bottomDeadzoneMixed: boolean;
  setBottomDeadzoneForSelection: (value: number) => void;
  tachyonBusy: boolean;
  tachyon: boolean;
  handleTachyonChange: (enabled: boolean) => Promise<void>;
  deviceConnected: boolean;
  setQuickPreviewMode: Dispatch<SetStateAction<'none' | 'actuation' | 'rapid' | 'deadzone'>>;
  /** The release point with Rapid Trigger off, where the board has one. */
  releasePoint?: ReleasePointControl;
  /** Per-key release depths for the preview (keys with Rapid Trigger off). */
  releaseByKey?: Record<string, number>;
}
function QuickSettingsPage({
  model,
  limits,
  advancedBindings,
  selectedKeys,
  toggleKey,
  onSelectKeys,
  quickPreviewMode,
  actuationByKey,
  rapidPreviewByKey,
  deadzonePreviewByKey,
  hasSelection,
  allSelected,
  selectAll,
  discardSelection,
  selectedSwitch,
  switchProfileMixed,
  actuation,
  actuationMixed,
  setActuationForSelection,
  rapidTrigger,
  rapidTriggerMixed,
  setRapidTriggerForSelection,
  rapidTriggerControlsEnabled,
  splitSensitivity,
  splitSensitivityMixed,
  setSplitSensitivityForSelection,
  splitSensitivityControlsEnabled,
  rapidSensitivity,
  rapidSensitivityMixed,
  setRapidSensitivityForSelection,
  pressSensitivity,
  pressSensitivityMixed,
  setPressSensitivityForSelection,
  releaseSensitivity,
  releaseSensitivityMixed,
  setReleaseSensitivityForSelection,
  deadzoneEnabled,
  deadzoneEnabledMixed,
  setDeadzoneEnabledForSelection,
  deadzoneControlsEnabled,
  topDeadzone,
  topDeadzoneMixed,
  setTopDeadzoneForSelection,
  bottomDeadzone,
  bottomDeadzoneMixed,
  setBottomDeadzoneForSelection,
  tachyonBusy,
  tachyon,
  handleTachyonChange,
  deviceConnected,
  setQuickPreviewMode,
  releasePoint,
  releaseByKey
}: QuickSettingsPageProps) {
  const { tr } = useI18n();
  const lim = limits ?? travelLimitsForModel(model);
  const rapidTriggerValues = lim.rtValues;
  const minRt = lim.rtMin;
  // Coarse drag snapping is a convenience; a board that resolves finer than
  // 0.01 mm drags at its own step.
  const actuationDragStep = lim.step < 0.01 ? undefined : 0.05;
  const fineDragStep = lim.step < 0.01 ? undefined : 0.01;
  return (
    <div className="page quick-page page-enter">
      <section className="keyboard-stage">
        <Hero68Preview
          model={model}
          advancedBindings={advancedBindings}
          selectedKeys={selectedKeys}
          onToggleKey={toggleKey}
          onSelectKeys={onSelectKeys}
          overlayMode={quickPreviewMode}
          actuationValues={actuationByKey}
          releaseValues={releaseByKey}
          rapidPreviewValues={rapidPreviewByKey}
          deadzonePreviewValues={deadzonePreviewByKey}
        />
      </section>

      <div
        className={`selection-instruction ${hasSelection ? 'has-selection' : ''} ${quickPreviewMode !== 'none' ? 'is-highlighted' : ''}`}
      >
        {hasSelection
          ? tr(selectedKeys.size === 1 ? '{count} key selected.' : '{count} keys selected.', {
              count: selectedKeys.size
            })
          : tr(
              'To adjust Actuation Point, Rapid Trigger, or Dead Zone, select one or more keys first.'
            )}
      </div>

      <div className="quick-heading-row">
        <h1>{tr('Quick Settings')}</h1>
        <SelectionActions
          hasSelection={hasSelection}
          allSelected={allSelected}
          onSelectAll={selectAll}
          onDiscardSelection={discardSelection}
        />
      </div>

      <section className="quick-grid">
        <article
          className={`setting-card ${!hasSelection ? 'is-unavailable' : ''}`}
          onMouseEnter={() => setQuickPreviewMode('actuation')}
          onMouseLeave={() => setQuickPreviewMode('none')}
        >
          <div className="card-head compact-head">
            <h2>{tr('Actuation Point')}</h2>
            <p>
              {tr('Set the point at which a key activates when pressed for all selected keys.')}
            </p>
          </div>
          <div
            className={`actuation-visual with-switch-preview ${releasePoint ? 'has-release' : ''}`}
          >
            {/* two sliders fill the card; the Actuation Point page keeps the switch */}
            {!releasePoint && (
              <div
                className={`selected-switch-preview ${switchProfileMixed || (hasSelection && actuationMixed) ? 'is-mixed' : ''}`}
                aria-hidden="true"
              >
                <SwitchSimPreview
                  selectedSwitch={selectedSwitch}
                  switchProfileMixed={switchProfileMixed}
                  hasSelection={hasSelection}
                  actuation={actuation}
                  actuationMixed={actuationMixed}
                  deadzoneEnabled={deadzoneEnabled}
                  deadzoneEnabledMixed={deadzoneEnabledMixed}
                  topDeadzone={topDeadzone}
                  topDeadzoneMixed={topDeadzoneMixed}
                  bottomDeadzone={bottomDeadzone}
                  bottomDeadzoneMixed={bottomDeadzoneMixed}
                  showSwitchName
                />
              </div>
            )}
            <div className={releasePoint ? 'quick-actuation-sliders' : 'quick-actuation-single'}>
              <VerticalRangeControl
                value={actuation}
                min={lim.actuationMin}
                max={lim.actuationMax}
                step={lim.step}
                dragStep={actuationDragStep}
                suffix="mm"
                disabled={!hasSelection}
                direction="top"
                readout={releasePoint ? 'left' : undefined}
                caption={releasePoint ? tr('Actuation') : undefined}
                mixed={actuationMixed}
                mixedPlaceholder="MIXED"
                onChange={setActuationForSelection}
              />
              {releasePoint && (
                <ReleasePointSlider
                  releasePoint={releasePoint}
                  scaleMin={lim.actuationMin}
                  scaleMax={lim.actuationMax}
                  dragStep={actuationDragStep}
                  hasSelection={hasSelection}
                />
              )}
            </div>
          </div>
          <ReleasePointNote releasePoint={releasePoint} hasSelection={hasSelection} />
        </article>

        <article
          className={`setting-card ${!hasSelection ? 'is-unavailable' : ''}`}
          onMouseEnter={() => setQuickPreviewMode('rapid')}
          onMouseLeave={() => setQuickPreviewMode('none')}
        >
          <div className="card-head with-toggle compact-head">
            <div>
              <h2>{tr('Rapid Trigger')}</h2>
              <p>
                {tr(
                  'When enabled, selected keys dynamically activate and reset based on press and release movement.'
                )}
              </p>
            </div>
            <Toggle
              checked={rapidTrigger}
              mixed={rapidTriggerMixed}
              onChange={setRapidTriggerForSelection}
              label={tr('Rapid Trigger')}
              disabled={!hasSelection}
            />
          </div>

          <div className="split-row">
            <span>{tr('Separate press/release sensitivity')}</span>
            <Toggle
              checked={splitSensitivity}
              mixed={splitSensitivityMixed}
              onChange={setSplitSensitivityForSelection}
              label={tr('Separate press/release sensitivity')}
              disabled={!rapidTriggerControlsEnabled}
            />
          </div>

          {!splitSensitivity && !splitSensitivityMixed ? (
            <>
              <div className="setting-subtitle">{tr('Sensitivity')}</div>
              <div className="range-stack">
                <RangeControl
                  value={rapidSensitivity}
                  min={minRt}
                  max={lim.rtMax}
                  step={lim.step}
                  dragStep={fineDragStep}
                  allowedValues={rapidTriggerValues}
                  suffix="mm"
                  recommendedValue={0.65}
                  mixed={rapidSensitivityMixed}
                  disabled={!splitSensitivityControlsEnabled}
                  onChange={setRapidSensitivityForSelection}
                />
                <div className="range-labels">
                  <span>{tr('High')}</span>
                  <span>{tr('Low')}</span>
                </div>
              </div>
            </>
          ) : (
            <div className="separate-sensitivity-grid">
              <div className="separate-sensitivity-item">
                <div className="setting-subtitle">{tr('Press')}</div>
                <div className="range-stack">
                  <RangeControl
                    value={pressSensitivity}
                    min={minRt}
                    max={lim.rtMax}
                    step={lim.step}
                    dragStep={fineDragStep}
                    allowedValues={rapidTriggerValues}
                    suffix="mm"
                    recommendedValue={0.5}
                    mixed={pressSensitivityMixed || splitSensitivityMixed}
                    disabled={!splitSensitivityControlsEnabled}
                    onChange={setPressSensitivityForSelection}
                  />
                  <div className="range-labels">
                    <span>{tr('High')}</span>
                    <span>{tr('Low')}</span>
                  </div>
                </div>
              </div>
              <div className="separate-sensitivity-item">
                <div className="setting-subtitle">{tr('Release')}</div>
                <div className="range-stack">
                  <RangeControl
                    value={releaseSensitivity}
                    min={minRt}
                    max={lim.rtMax}
                    step={lim.step}
                    dragStep={fineDragStep}
                    allowedValues={rapidTriggerValues}
                    suffix="mm"
                    recommendedValue={0.55}
                    mixed={releaseSensitivityMixed || splitSensitivityMixed}
                    disabled={!splitSensitivityControlsEnabled}
                    onChange={setReleaseSensitivityForSelection}
                  />
                  <div className="range-labels">
                    <span>{tr('High')}</span>
                    <span>{tr('Low')}</span>
                  </div>
                </div>
              </div>
            </div>
          )}
        </article>

        <article
          className={`setting-card deadzone-setting-card ${!hasSelection ? 'is-unavailable' : ''}`}
          onMouseEnter={() => setQuickPreviewMode('deadzone')}
          onMouseLeave={() => setQuickPreviewMode('none')}
        >
          <div className="card-head with-toggle compact-head deadzone-title-row">
            <div>
              <h2>{tr('Dead zone setting')}</h2>
              <p>
                {tr(
                  'The top dead zone reduces false touches, while the bottom dead zone reduces disconnection.'
                )}
              </p>
            </div>
            <Toggle
              checked={deadzoneEnabled}
              mixed={deadzoneEnabledMixed}
              onChange={setDeadzoneEnabledForSelection}
              label={tr('Dead zone setting')}
              disabled={!hasSelection}
            />
          </div>
          <div className="deadzone-grid standalone-deadzone-grid">
            <div className="deadzone-card">
              <div className="deadzone-head">{tr('Top dead zone')}</div>
              <VerticalRangeControl
                value={topDeadzone}
                min={0}
                max={lim.deadzoneMax}
                step={lim.step}
                suffix="mm"
                disabled={!deadzoneControlsEnabled}
                mixed={topDeadzoneMixed}
                direction="top"
                onChange={setTopDeadzoneForSelection}
              />
            </div>
            <div className="deadzone-card">
              <div className="deadzone-head">{tr('Bottom dead zone')}</div>
              <VerticalRangeControl
                value={bottomDeadzone}
                min={0}
                max={lim.deadzoneMax}
                step={lim.step}
                suffix="mm"
                disabled={!deadzoneControlsEnabled}
                mixed={bottomDeadzoneMixed}
                direction="bottom"
                onChange={setBottomDeadzoneForSelection}
              />
            </div>
          </div>
        </article>

        <article
          className="setting-card tachyon-card"
          onMouseEnter={() => setQuickPreviewMode('none')}
        >
          <div className="tachyon-card-inner">
            <div>
              <div className="card-head with-toggle compact-head tachyon-head-inline">
                <h2>{tr('Tachyon Mode')}</h2>
                <Toggle
                  checked={tachyon}
                  onChange={handleTachyonChange}
                  label={tr('Tachyon Mode')}
                  disabled={!deviceConnected || tachyonBusy}
                />
              </div>
              <p className="tachyon-copy">
                {tr(
                  'Tachyon Mode uses 8000 Hz polling and turns off key and side lighting. Custom Effects, Rhythm Sync and automatic Hall polling are paused. The background app stays open. Hall Stream and Visual Feedback you enable remain available.'
                )}
              </p>
            </div>
          </div>
        </article>
      </section>
    </div>
  );
}
export { QuickSettingsPage };
