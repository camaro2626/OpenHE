import { SelectionActions } from '../app/components/SelectionActions';
import { useI18n } from '../i18n';
import { useState, type Dispatch, type SetStateAction } from 'react';
import Hero68Preview from '../components/Hero68Preview';
import FeatureHelp from '../components/FeatureHelp';
import type { AdvancedBinding } from '../protocol/hero68/advanced';
import { heroLayout } from '../keyboard/layout';
import type { HeroDeviceModelId } from '../keyboard/devices';
import { travelLimitsForModel, type TravelLimits } from '../app/helpers';
import { Toggle } from '../app/components/Toggle';
import { RangeControl } from '../app/components/RangeControl';
import { VerticalRangeControl } from '../app/components/VerticalRangeControl';
export interface RapidPageProps {
  model: HeroDeviceModelId;
  /** Slider limits; OpenAula's defaults for the model when absent. */
  limits?: TravelLimits;
  advancedBindings: AdvancedBinding[];
  selectedKeys: Set<string>;
  toggleKey: (keyId: string) => void;
  onSelectKeys?: (nextKeys: Set<string>) => void;
  quickPreviewMode: 'none' | 'actuation' | 'rapid' | 'deadzone';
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
  setQuickPreviewMode: Dispatch<SetStateAction<'none' | 'actuation' | 'rapid' | 'deadzone'>>;
  rapidTriggerByKey: Record<string, boolean>;
  /** Continuous Rapid Trigger, shown as a sub-option of Rapid Trigger where the board has it. */
  continuous?: {
    checked: boolean;
    mixed: boolean;
    onChange: (value: boolean) => void;
    disabled: boolean;
  };
}
function RapidPage({
  model,
  limits,
  advancedBindings,
  selectedKeys,
  toggleKey,
  onSelectKeys,
  quickPreviewMode,
  rapidPreviewByKey,
  deadzonePreviewByKey,
  hasSelection,
  allSelected,
  selectAll,
  discardSelection,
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
  setQuickPreviewMode,
  rapidTriggerByKey,
  continuous
}: RapidPageProps) {
  const { tr } = useI18n();
  const [cardHovered, setCardHovered] = useState(false);
  const lim = limits ?? travelLimitsForModel(model);
  const rapidTriggerValues = lim.rtValues;
  const minRt = lim.rtMin;
  return (
    <div className="page quick-page rapid-page page-enter">
      <section className="keyboard-stage rapid-keyboard-stage">
        <Hero68Preview
          model={model}
          advancedBindings={advancedBindings}
          selectedKeys={selectedKeys}
          onToggleKey={toggleKey}
          onSelectKeys={onSelectKeys}
          overlayMode={quickPreviewMode === 'deadzone' ? 'deadzone' : 'rapid'}
          rapidPreviewValues={rapidPreviewByKey}
          deadzonePreviewValues={deadzonePreviewByKey}
        />
      </section>

      <div
        className={`selection-instruction rapid-selection-instruction ${hasSelection ? 'has-selection' : ''} ${cardHovered ? 'is-highlighted' : ''}`}
      >
        {hasSelection
          ? tr(
              selectedKeys.size === 1
                ? 'Adjusting Rapid Trigger for {count} selected key.'
                : 'Adjusting Rapid Trigger for {count} selected keys.',
              {
                count: selectedKeys.size
              }
            )
          : tr('To adjust Rapid Trigger, please select one or more keys first.')}
      </div>

      <div className="quick-heading-row rapid-heading-row">
        <div className="rapid-title-wrap">
          <h1>{tr('Rapid Trigger')}</h1>
          <FeatureHelp
            title="Rapid Trigger"
            paragraphs={[
              'Rapid Trigger dynamically adjusts the actuation and deactivation points. After the key reaches its actuation point, pressing it down activates it and releasing it resets it according to the sensitivity you set.',
              "This can make repeated inputs faster in competitive games: you don't have to fully release a key before pressing it again. A lower sensitivity value requires less movement, while a higher value helps avoid unintended inputs."
            ]}
          />
        </div>
        <SelectionActions
          hasSelection={hasSelection}
          allSelected={allSelected}
          onSelectAll={selectAll}
          onDiscardSelection={discardSelection}
        />
      </div>

      <section className="rapid-woot-grid">
        <article
          className={`setting-card rapid-woot-card rapid-enable-card ${!hasSelection ? 'is-unavailable' : ''}`}
          onMouseEnter={() => {
            setQuickPreviewMode('rapid');
            setCardHovered(true);
          }}
          onMouseLeave={() => setCardHovered(false)}
        >
          <div className="rapid-card-head with-control">
            <h2>{tr('Enable Rapid Trigger')}</h2>
            <Toggle
              checked={rapidTrigger}
              mixed={rapidTriggerMixed}
              onChange={setRapidTriggerForSelection}
              label={tr('Rapid Trigger')}
              disabled={!hasSelection}
            />
          </div>
          <p className="rapid-card-copy">
            {tr(
              'Rapid Trigger dynamically actuates and resets your key based on your intention to press or release the key. Rapid Trigger starts and ends after the actuation point.'
            )}
          </p>
          {continuous && (
            <div className="rapid-split-row rapid-continuous-row">
              <span className="rapid-split-label">
                {tr('Continuous')}{' '}
                <FeatureHelp
                  title="Continuous Rapid Trigger"
                  paragraphs={[
                    'Rapid Trigger stays active until the key is fully released, instead of ending once the key rises above the actuation point.',
                    'Useful when you hold keys shallow and want every small lift and press to count, wherever it happens in the travel.'
                  ]}
                />
              </span>
              <Toggle
                checked={continuous.checked}
                mixed={continuous.mixed}
                onChange={continuous.onChange}
                label={tr('Continuous Rapid Trigger')}
                disabled={continuous.disabled}
              />
            </div>
          )}
          <div className="rapid-enabled-summary">
            <span>
              {tr('ENABLED ON')}{' '}
              <strong>
                {heroLayout(model).keyIds.filter(keyId => rapidTriggerByKey[keyId]).length}
              </strong>{' '}
              {tr('KEYS')}
            </span>
          </div>
        </article>

        <article
          className={`setting-card rapid-woot-card rapid-sensitivity-card ${!rapidTriggerControlsEnabled ? 'is-unavailable' : ''}`}
          onMouseEnter={() => setQuickPreviewMode('rapid')}
        >
          <div className="rapid-card-head">
            <h2>{tr('Rapid Trigger Sensitivity')}</h2>
          </div>

          <div className="rapid-split-row">
            <span className="rapid-split-label">
              {tr('Split sensitivity')}{' '}
              <FeatureHelp
                title="Split sensitivity"
                paragraphs={[
                  'Set separate Rapid Trigger sensitivities for pressing and releasing a key. Press sensitivity controls how far the key moves down to reactivate; release sensitivity controls how far it moves up to reset.',
                  'Use a smaller release value for a quicker reset, or a larger press value to reduce accidental reactivation. With split sensitivity off, the same value applies in both directions.'
                ]}
              />
            </span>
            <Toggle
              checked={splitSensitivity}
              mixed={splitSensitivityMixed}
              onChange={setSplitSensitivityForSelection}
              label={tr('Split sensitivity')}
              disabled={!rapidTriggerControlsEnabled}
            />
          </div>

          {!splitSensitivity && !splitSensitivityMixed ? (
            <div className="rapid-sensitivity-control">
              <div className="rapid-control-label">{tr('SENSITIVITY')}</div>
              <RangeControl
                value={rapidSensitivity}
                min={minRt}
                max={lim.rtMax}
                step={lim.step}
                dragStep={lim.step < 0.01 ? undefined : 0.01}
                allowedValues={rapidTriggerValues}
                suffix="mm"
                recommendedValue={0.65}
                mixed={rapidSensitivityMixed}
                disabled={!splitSensitivityControlsEnabled}
                onChange={setRapidSensitivityForSelection}
              />
              <div className="rapid-range-labels">
                <span>{tr('HIGH')}</span>
                <span>{tr('LOW')}</span>
              </div>
            </div>
          ) : (
            <div className="rapid-split-controls">
              <div>
                <div className="rapid-control-label">{tr('PRESS')}</div>
                <RangeControl
                  value={pressSensitivity}
                  min={minRt}
                  max={lim.rtMax}
                  step={lim.step}
                  dragStep={lim.step < 0.01 ? undefined : 0.01}
                  allowedValues={rapidTriggerValues}
                  suffix="mm"
                  recommendedValue={0.5}
                  mixed={pressSensitivityMixed || splitSensitivityMixed}
                  disabled={!splitSensitivityControlsEnabled}
                  onChange={setPressSensitivityForSelection}
                />
              </div>
              <div>
                <div className="rapid-control-label">{tr('RELEASE')}</div>
                <RangeControl
                  value={releaseSensitivity}
                  min={minRt}
                  max={lim.rtMax}
                  step={lim.step}
                  dragStep={lim.step < 0.01 ? undefined : 0.01}
                  allowedValues={rapidTriggerValues}
                  suffix="mm"
                  recommendedValue={0.55}
                  mixed={releaseSensitivityMixed || splitSensitivityMixed}
                  disabled={!splitSensitivityControlsEnabled}
                  onChange={setReleaseSensitivityForSelection}
                />
              </div>
            </div>
          )}
        </article>

        <article
          className={`setting-card rapid-woot-card rapid-deadzone-card ${!hasSelection ? 'is-unavailable' : ''}`}
          onMouseEnter={() => {
            setQuickPreviewMode('deadzone');
            setCardHovered(true);
          }}
          onMouseLeave={() => {
            setQuickPreviewMode('rapid');
            setCardHovered(false);
          }}
        >
          <div className="rapid-card-head with-control">
            <h2>{tr('Dead Zone')}</h2>
            <Toggle
              checked={deadzoneEnabled}
              mixed={deadzoneEnabledMixed}
              onChange={setDeadzoneEnabledForSelection}
              label={tr('Dead Zone')}
              disabled={!hasSelection}
            />
          </div>
          <p className="rapid-card-copy rapid-deadzone-copy">
            {tr(
              'The top dead zone reduces false touches, while the bottom dead zone helps prevent unintended release near full travel.'
            )}
          </p>

          <div className="deadzone-grid rapid-deadzone-grid">
            <div className="deadzone-card rapid-deadzone-control-card">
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
            <div className="deadzone-card rapid-deadzone-control-card">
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
      </section>
    </div>
  );
}
export { RapidPage };
