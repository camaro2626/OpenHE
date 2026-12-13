import FeatureHelp from '../../components/FeatureHelp';
import { useI18n } from '../../i18n';
import { VerticalRangeControl } from './VerticalRangeControl';

/** Release point with Rapid Trigger off, where the board has one (RongYuan, Sparklink). */
export type ReleasePointControl = {
  value: number;
  mixed: boolean;
  onChange: (value: number) => void;
  min: number;
  /** The deepest it may go: the actuation point, where the release is a depth. */
  max: number;
  step: number;
  /** Every selected key uses Rapid Trigger, which ignores the release point. */
  rapidTriggerOn?: boolean;
};

/**
 * The release point's vertical slider, beside the actuation slider and on the
 * same scale (`scaleMin`..`scaleMax`), its box on the right. It stops at
 * `releasePoint.max` and greys out while Rapid Trigger is on.
 */
export function ReleasePointSlider({
  releasePoint,
  scaleMin,
  scaleMax,
  dragStep,
  hasSelection
}: {
  releasePoint: ReleasePointControl;
  scaleMin: number;
  scaleMax: number;
  dragStep?: number;
  hasSelection: boolean;
}) {
  const { tr } = useI18n();
  return (
    <div
      className={`actuation-release-slider ${releasePoint.rapidTriggerOn ? 'is-unavailable' : ''}`}
    >
      <VerticalRangeControl
        value={releasePoint.value}
        min={scaleMin}
        max={scaleMax}
        limit={releasePoint.max}
        step={releasePoint.step}
        dragStep={dragStep}
        suffix="mm"
        direction="top"
        caption={
          <>
            {tr('Release')}{' '}
            <FeatureHelp
              title="Release point"
              paragraphs={[
                'With Rapid Trigger off, the key lets go when it rises above this depth.',
                'Set it at the actuation point for a quick release, or shallower to avoid chatter. It cannot go deeper than the actuation point. Rapid Trigger keys ignore it.'
              ]}
            />
          </>
        }
        disabled={!hasSelection || releasePoint.rapidTriggerOn}
        mixed={releasePoint.mixed}
        mixedPlaceholder="MIXED"
        onChange={releasePoint.onChange}
      />
    </div>
  );
}

/** Shown under the sliders while Rapid Trigger makes the release point not apply. */
export function ReleasePointNote({
  releasePoint,
  hasSelection
}: {
  releasePoint?: ReleasePointControl;
  hasSelection: boolean;
}) {
  const { tr } = useI18n();
  if (!releasePoint || !hasSelection || !releasePoint.rapidTriggerOn) return null;
  return (
    <p className="actuation-release-note">
      {tr('Rapid Trigger is on for these keys, so they release with Rapid Trigger instead.')}
    </p>
  );
}
