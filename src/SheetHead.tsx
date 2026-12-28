import { computed, Image, pixelRatio, signal, Text, View, type JSX } from "nsh";
import { artUrl, figureUrl } from "./data";
import { createArtwork, Icon, imageOff, ResourceIcon } from "./Icon";
import { narrow } from "./layout";
import { colors, radius, type } from "./theme";

/** From this text size on, the level and the facts grow no more: they are large already, and "85 → 86" stays on one line. */
const LARGEST = 1.15;

/** The top of an upgrade's sheet, or of a player to import: the name and a large level, beside the picture. */
export function SheetHead(props: {
  name: string;
  /** A line under the name, such as the hero of equipment. */
  of?: string | null;
  level: number | null;
  to: number | null;
  /** The last line, such as how far that is from the maximum. */
  detail: string | null;
  art: string | null;
  /** What stands for an item without artwork. */
  placeholder?: string | null;
}) {
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
      <View style={{ flex: 1, gap: 4 }}>
        {/* Without a level the name is the large text. */}
        <Text role="header" style={[props.level === null ? type.headlineSmall : type.titleMedium, { color: colors().textHigh }]}>{props.name}</Text>
        <If when={props.of}>{(of) => <Text style={[type.bodyMedium, { color: colors().textMedium }]}>{of()}</Text>}</If>
        <If when={props.level !== null}>
          <Text maxFontSizeMultiplier={LARGEST} style={[type.displaySmall, { fontWeight: 400, color: colors().textHigh }]}>
            {props.to === null ? `${props.level}` : `${props.level} → ${props.to}`}
          </Text>
        </If>
        <If when={props.detail}>
          {(detail) => <Text style={[type.bodyMedium, { color: colors().textMedium }]}>{detail()}</Text>}
        </If>
      </View>
      <Figure art={props.art} placeholder={props.placeholder} size={narrow() ? 132 : 148} />
    </View>
  );
}

/** How far a picture is enlarged at most. Those of buildings, traps and spells are small and get blurred beyond it. */
const ENLARGED = 1.5;
/** The longer side of each picture that has loaded, in its own pixels. */
const sides = signal<Record<string, number>>({});

/**
 * A picture without a card, a hero, troop or pet as a whole figure; a smaller icon where there is none or it did not load.
 * A picture that is too small for `size` stands smaller in the middle.
 */
export function Figure(props: { art: string | null; placeholder?: string | null; size: number }) {
  const figure = createArtwork(() => props.art && figureUrl(props.art));
  const icon = createArtwork(() => props.art && artUrl(props.art));
  const art = computed(() => figure.url() ?? icon.url());
  const box = computed(() => (art() ? props.size : 88));
  const side = computed(() => (art() ? sides()[art()!] : undefined));
  const size = computed(() => (side() === undefined ? box() : Math.min(box(), (side()! * ENLARGED) / pixelRatio())));
  return (
    <View style={{ width: box(), height: box(), alignItems: "center", justifyContent: "center" }}>
      <Image
        src={art() ?? props.placeholder ?? imageOff}
        fadeDuration={0}
        onLoad={({ size: { width, height } }) => {
          const url = art();
          if (url) sides.update((old) => ({ ...old, [url]: Math.max(width, height) }));
        }}
        onError={() => (figure.url() ? figure.fail() : icon.fail())}
        style={{
          width: size(),
          height: size(),
          // Until its size is known, so that it does not shrink before the player's eyes.
          opacity: art() && side() === undefined ? 0 : 1,
          borderRadius: radius.xl,
          backgroundColor: art() ? "transparent" : colors().surface3,
          objectFit: art() ? "contain" : "none",
          tintColor: art() ? undefined : colors().textLow,
        }}
      />
    </View>
  );
}

/** How many levels are left, for under the level; `null` at the maximum and for what has none. */
export function levelsLeft(level: number | null, hallMax: number | null): string | null {
  const left = level === null || hallMax === null ? 0 : hallMax - level;
  if (left <= 0) return null;
  return left === 1 ? "The last level for this hall" : `${left} levels to the maximum`;
}

/** Facts beside each other, on more lines when they don't fit. */
export function Facts(props: { children?: JSX.Element }) {
  return <View style={{ flexDirection: "row", flexWrap: "wrap", columnGap: 28, rowGap: 12 }}>{props.children}</View>;
}

/** One fact: a large value, after an icon or a resource's artwork, and what it is. */
export function Fact(props: { label: string; value: string; spoken: string; icon?: string; art?: string | null }) {
  return (
    <View accessible accessibilityLabel={props.spoken} style={{ gap: 2 }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
        <If when={props.icon}>{(icon) => <Icon icon={icon()} size={22} tone="medium" />}</If>
        <If when={props.art !== undefined}>
          <ResourceIcon url={props.art ? artUrl(props.art) : null} size={22} />
        </If>
        <Text
          maxFontSizeMultiplier={LARGEST}
          style={[type.headlineSmall, { fontWeight: 400, fontVariant: ["tabular-nums"], color: colors().textHigh }]}
        >
          {props.value}
        </Text>
      </View>
      <Text style={[type.bodySmall, { color: colors().textMedium }]}>{props.label}</Text>
    </View>
  );
}
