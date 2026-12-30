import { type PitchSample, splitCurve, type TimeRange } from "./pitch-line";

type PitchControl = PitchControlPoint | PitchControlCurve;

export function isCurve(control: PitchControl): control is PitchControlCurve {
  // Call the method instead of checking its type: the Lua host does not report its methods as
  // functions, so a type check takes every pitch line for a pitch point.
  try {
    return (control as PitchControlCurve).getPoints().length > 0;
  } catch (_error) {
    // Pitch points have no such method.
    return false;
  }
}

/** A snapshot of the group's pitch controls, safe to iterate while adding or removing them. */
export function pitchControls(group: NoteGroup): PitchControl[] {
  const controls: PitchControl[] = [];
  // The Lua host counts from 1.
  for (let i = 1; i <= group.getNumPitchControls(); i++) {
    controls.push(group.getPitchControl(i));
  }
  return controls;
}

export function absoluteSamples(curve: PitchControlCurve): PitchSample[] {
  const position = curve.getPosition();
  const pitch = curve.getPitch();
  return curve
    .getPoints()
    .map(([time, value]): PitchSample => [position + time, pitch + value])
    .sort((a, b) => a[0] - b[0]);
}

export function addPoint(group: NoteGroup, [time, pitch]: PitchSample): void {
  const point = SV.create("PitchControlPoint");
  point.setPosition(time);
  point.setPitch(pitch);
  group.addPitchControl(point);
}

/** Adds a pitch line through the samples, anchored at `anchorPitch`. */
export function addCurve(group: NoteGroup, samples: PitchSample[], anchorPitch: number): void {
  const position = samples[0][0];
  const curve = SV.create("PitchControlCurve");
  curve.setPosition(position);
  curve.setPitch(anchorPitch);
  curve.setPoints(
    samples.map(([time, pitch]): [Blick, number] => [time - position, pitch - anchorPitch]),
  );
  group.addPitchControl(curve);
}

/** Replaces a pitch line with the given parts of it. */
export function replaceCurve(
  group: NoteGroup,
  curve: PitchControlCurve,
  parts: PitchSample[][],
): void {
  const anchorPitch = curve.getPitch();
  group.removePitchControl(curve.getIndexInParent());
  parts.forEach((part) => {
    addCurve(group, part, anchorPitch);
  });
}

/** Removes the manual pitch inside the ranges; pitch lines crossing an edge keep the outside part. */
export function clearPitchControls(group: NoteGroup, ranges: TimeRange[]): void {
  pitchControls(group).forEach((control) => {
    if (isCurve(control)) {
      const { converted, remainders } = splitCurve(absoluteSamples(control), ranges);
      if (converted.length > 0) {
        replaceCurve(group, control, remainders);
      }
    } else if (isInside(control.getPosition(), ranges)) {
      group.removePitchControl(control.getIndexInParent());
    }
  });
}

export function isInside(time: Blick, ranges: TimeRange[]): boolean {
  return ranges.some((range) => time >= range.start && time <= range.end);
}
