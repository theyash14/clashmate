import { computed, Image, signal, Text, View } from "nsh";
import { Icon as SetIcon } from "nsh-icon";
import { ImageOff } from "nsh-icon-lucide";
import { colors, radius, type } from "./theme";

/** The text classes of theme.json's colours: nsh-icon takes its colour from a class, not a prop. */
const tones = {
  high: "text-text-high",
  medium: "text-text-medium",
  low: "text-text-low",
  accent: "text-accent",
  onAccent: "text-on-accent",
  onAccentContainer: "text-on-accent-container",
  glass: "text-glass-text",
  upgrading: "text-upgrading",
  ready: "text-ready",
  error: "text-error",
};

/** A Lucide icon (a constant of nsh-icon-lucide) with the design's 1.75 line. */
export function Icon(props: { icon: string; tone: keyof typeof tones; size?: number }) {
  return <SetIcon icon={props.icon} size={props.size ?? 24} strokeWidth={1.75} class={tones[props.tone]} />;
}

/**
 * The same icon as a picture for `Image`, which a list's rows can swap for artwork without another view. Tint it with
 * `tintColor`. Call it once per icon, outside components. With `box` it stands in an empty square of that size, for a
 * target larger than what it shows: in the middle from top to bottom, and at the right end.
 */
export const iconImage = (icon: string, size = 24, box = size) => {
  const side = (24 * box) / size;
  return icon
    .replace("width='24' height='24'", `width='${box}' height='${box}'`)
    .replace("viewBox='0 0 24 24'", `viewBox='${24 - side} ${12 - side / 2} ${side} ${side}'`)
    .replace("stroke-width='2'", "stroke-width='1.75'")
    .replace("currentColor", "black");
};

export const imageOff = iconImage(ImageOff);

/** The artwork that did not load, kept by URL because the list reuses its rows for other items. */
const failed = signal<ReadonlySet<string>>(new Set());

/** Loads artwork before its row shows, so that a fast scroll finds it decoded. */
export function prefetchArtwork(url: string) {
  if (!failed().has(url)) Image.prefetch(url).catch(() => {});
}

/** The URL to show, `null` without one or once it did not load. */
export function createArtwork(source: () => string | null) {
  const url = computed(() => {
    const src = source();
    return src && !failed().has(src) ? src : null;
  });
  return {
    url: () => url(),
    fail() {
      const src = url();
      if (src) failed.update((old) => new Set(old).add(src));
    },
  };
}

/** Remote artwork, or an icon in a well in its place: one view, whatever it shows. With `bare` the artwork has no well. */
export function Artwork(props: { url: string | null; placeholder?: string | null; size: number; corner: number; bare?: boolean }) {
  const { url, fail } = createArtwork(() => props.url);
  return (
    <Image
      src={url() ?? props.placeholder ?? imageOff}
      fadeDuration={0}
      onError={fail}
      style={{
        width: props.size,
        height: props.size,
        borderRadius: props.corner,
        backgroundColor: props.bare && url() ? "transparent" : colors().surface3,
        objectFit: url() ? "contain" : "none",
        tintColor: url() ? undefined : colors().textLow,
      }}
    />
  );
}

/** A resource's in-game artwork. Without it, its name, or a dot where the name stands already (no `name`). */
export function ResourceIcon(props: { url: string | null; size: number; name?: string | null }) {
  const { url, fail } = createArtwork(() => props.url);
  return (
    <If
      when={url()}
      else={
        <If
          when={props.name}
          else={<View style={{ width: 8, height: 8, borderRadius: radius.full, backgroundColor: colors().textLow }} />}
        >
          {(name) => <Text style={[type.numeralBody, { color: colors().textMedium }]}>{name()}</Text>}
        </If>
      }
    >
      {(src) => (
        <Image
          src={src()}
          fadeDuration={0}
          onError={fail}
          style={{ width: props.size, height: props.size, objectFit: "contain" }}
        />
      )}
    </If>
  );
}
