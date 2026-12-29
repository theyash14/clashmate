import { computed, effect, signal, Image, List, safeArea, Text, View, type ListRef, type Signal } from "nsh";
import { Bell, ChevronRight, ClipboardPaste, Crown, Info, SlidersHorizontal } from "nsh-icon-lucide";
import { plural } from "./BuilderStrip";
import { arrangement, FilterSheet, untouched, UPGRADE_CHOICES } from "./arrange";
import { catalogPhase, syncCatalog } from "./catalog";
import { Action, Bar, IconButton, MoreMenu, VillageSwitch } from "./controls";
import { amount, artUrl, duration, figureUrl, listHeroes, spokenDuration, village, type Upgrade } from "./data";
import { Artwork, createArtwork, Icon, imageOff } from "./Icon";
import { createSheet } from "./sheet";
import { createFade } from "./motion";
import { CARD_PRESSED, colors, divider, pressing, pressRow, radius, ripple, type } from "./theme";
import { heroColumns, largeText, pageBottom, pageGutter } from "./layout";
import { Levels, Ores, Pair, Progress } from "./UpgradeRow";

/** The heroes of one village as cards, two to four in a row, then the Home Village's equipment. */
export function HeroesScreen(props: { builderBase: Signal<boolean>; onImport: () => void; onReminders: () => void }) {
  const hasBuilderBase = computed(() => (village()?.builderHall ?? null) !== null);
  const builderBase = computed(() => props.builderBase() && hasBuilderBase());
  const data = computed(() => listHeroes(builderBase(), arrangement()));
  const sheet = createSheet(() => [...data().heroes, ...data().equipment], { builderBase, onImport: () => props.onImport() });
  const arranging = signal(false);
  const fade = createFade(() => builderBase());
  let list: ListRef | undefined;
  // The other village starts at its top.
  effect(() => {
    builderBase();
    list?.scrollToOffset({ offset: 0, animated: false });
  });
  const filtered = computed(() => arrangement().show.length < UPGRADE_CHOICES.show.length);
  /** The cards in their rows, the last one filled up with nothing. */
  const lines = computed(() => {
    const { heroes } = data();
    const columns = heroColumns();
    const line = (first: number) => Array.from({ length: columns }, (_, i) => ({ column: i, hero: heroes[first + i] ?? null }));
    return heroes.flatMap((hero, i) => (i % columns ? [] : [{ id: hero.id, cells: line(i) }]));
  });

  return (
    <View style={{ flex: 1, paddingTop: safeArea().top }}>
      <View style={{ minHeight: 64, flexDirection: "row", alignItems: "center", paddingLeft: pageGutter(960), paddingRight: pageGutter(960) - 12 }}>
        <Text role="header" style={[type.headlineSmall, { flex: 1, color: colors().textHigh }]}>Heroes</Text>
        <If when={village()}>
          <IconButton
            icon={SlidersHorizontal}
            label="Sort and filter"
            active={!untouched(arrangement(), UPGRADE_CHOICES)}
            onPress={() => arranging.set(true)}
          />
        </If>
        <MoreMenu
          items={[
            { icon: ClipboardPaste, label: "Import player data", onSelect: props.onImport },
            { icon: Bell, label: "Notifications", onSelect: props.onReminders },
          ]}
        />
      </View>
      <List
        ref={(node) => (list = node)}
        testID="heroes"
        each={data().equipment}
        keyExtractor={(u) => u.id}
        estimatedItemSize={120}
        style={{ flex: 1 }}
        contentStyle={{ paddingHorizontal: pageGutter(960), paddingBottom: 24 + pageBottom() }}
        header={
          <View style={{ gap: 8 }}>
            <If when={hasBuilderBase()}>
              <VillageSwitch builderBase={builderBase()} onChange={(on) => props.builderBase.set(on)} />
            </If>
            <View style={{ opacity: fade }}>
              <Each of={lines()} key={(l) => l.id}>
                {(line) => (
                  <View style={{ flexDirection: "row", gap: 24 }}>
                    <Each of={line().cells} key={(c) => c.column}>
                      {(cell) => (
                        <If when={cell().hero} else={<View style={{ flex: 1 }} />}>
                          {(hero) => <HeroCard item={hero()} now={sheet.now()} onOpen={() => sheet.open(hero())} />}
                        </If>
                      )}
                    </Each>
                  </View>
                )}
              </Each>
            </View>
            <If when={data().heroes.length === 0}>
              <None filtered={filtered()} onImport={props.onImport} />
            </If>
            <If when={data().equipment.length > 0}>
              <View style={{ paddingTop: 16, opacity: fade }}>
                <Title text="Equipment" count={data().equipment.length} />
              </View>
            </If>
          </View>
        }
      >
        {(item) => (
          <View style={{ opacity: fade }}>
            <EquipmentRow item={item()} first={item().id === data().equipment[0]?.id} onOpen={() => sheet.open(item())} />
          </View>
        )}
      </List>
      <sheet.Sheet />
      <FilterSheet
        open={arranging()}
        value={arrangement()}
        choices={UPGRADE_CHOICES}
        onClose={() => arranging.set(false)}
        onApply={(to) => arrangement.set(to)}
      />
    </View>
  );
}

function Title(props: { text: string; count: number }) {
  return (
    <View style={{ minHeight: 40, flexDirection: "row", alignItems: "center", gap: 8 }}>
      <Text role="header" accessibilityLabel={`${props.text}, ${props.count}`} style={[type.titleMedium, { color: colors().textHigh }]}>{props.text}</Text>
      <Text importantForAccessibility="no" style={[type.numeralSmall, { color: colors().textLow }]}>{`${props.count}`}</Text>
    </View>
  );
}

/** Why there are no heroes, and what helps. */
function None(props: { filtered: boolean; onImport: () => void }) {
  const waiting = computed(() => village()?.catalogReady === false);
  return (
    <View style={{ gap: 16, paddingVertical: 8 }}>
      <View style={{ flexDirection: "row", gap: 12 }}>
        <Icon icon={waiting() ? Info : Crown} tone="low" />
        <Text style={[type.bodyMedium, { flex: 1, color: colors().textMedium }]}>
          {waiting()
            ? "Your heroes show here once the game data has downloaded."
            : props.filtered
              ? "No heroes match your filters."
              : village()
              ? "No heroes in your last import."
              : "Import your player data to see your heroes and their equipment."}
        </Text>
      </View>
      <If when={waiting()}>
        <Action
          label={catalogPhase() === "loading" ? "Downloading game data" : "Download game data"}
          disabled={catalogPhase() === "loading"}
          onPress={() => void syncCatalog(true)}
        />
      </If>
      <If when={!village()}>
        <Action icon={ClipboardPaste} label="Import player data" primary onPress={props.onImport} />
      </If>
    </View>
  );
}

/** The hero's figure, name and a large level, then the timer or how far the level is from the hall's maximum. */
function HeroCard(props: { item: Upgrade; now: number; onOpen: () => void }) {
  const max = computed(() => props.item.state === "max");
  const timed = computed(() => props.item.state === "running" || props.item.state === "ready");
  const beside = computed(() => {
    if (max()) return "Max";
    if (timed()) return `→ ${props.item.next}`;
    return props.item.hallMax === null ? "" : `/ ${props.item.hallMax}`;
  });
  const over = computed(() => (props.item.endsAt ?? 0) <= props.now);
  const status = computed(() => {
    const { reason, hallMax, level } = props.item;
    if (reason !== null) return reason;
    return hallMax === null ? "Upgrade available" : `${plural(hallMax - level, "level")} left`;
  });
  const spoken = computed(() => {
    if (!timed()) return status();
    const left = (props.item.endsAt ?? 0) - props.now;
    return left <= 0 ? "Ready" : `Upgrading, ${spokenDuration(left)} left`;
  });
  const percent = computed(() => {
    if (max() || !props.item.hallMax) return max() ? 100 : 0;
    return Math.min(100, (props.item.level / props.item.hallMax) * 100);
  });
  const figure = createArtwork(() => props.item.art && figureUrl(props.item.art));
  const icon = createArtwork(() => props.item.art && artUrl(props.item.art));
  const art = computed(() => figure.url() ?? icon.url());
  return (
    <View style={{ flex: 1 }}>
      <View
        role="button"
        accessibilityLabel={`${props.item.name}, level ${props.item.level}. ${spoken()}`}
        onPress={props.onOpen}
        android={ripple()}
        activeStyle={CARD_PRESSED}
        style={[pressRow, pressing(), { gap: 8, paddingVertical: 12 }]}
      >
        <View style={{ height: 172 }}>
          <Image
            testID={figure.url() ? "hero-figure" : "hero-icon"}
            src={art() ?? imageOff}
            fadeDuration={0}
            onError={() => (figure.url() ? figure.fail() : icon.fail())}
            style={{
              flex: 1,
              borderRadius: radius.lg,
              backgroundColor: art() ? "transparent" : colors().surface3,
              objectFit: art() ? "contain" : "none",
              tintColor: art() ? undefined : colors().textLow,
            }}
          />
        </View>
        <Text style={[type.titleSmall, { color: colors().textMedium, numberOfLines: largeText() ? 2 : 1 }]}>{props.item.name}</Text>
        <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "baseline", columnGap: 4 }}>
          <Text style={[type.displaySmall, { fontWeight: 400, color: max() ? colors().textMedium : colors().textHigh }]}>
            {`${props.item.level}`}
          </Text>
          <Text style={[type.numeralSmall, { color: max() ? colors().textMedium : colors().textLow }]}>{beside()}</Text>
        </View>
        <If
          when={timed()}
          else={
            <Bar percent={percent()} color={max() ? colors().textMedium : colors().chart[2].base} height={6} moves />
          }
        >
          <Progress item={props.item} now={props.now} height={6} />
        </If>
        <Text style={[timed() ? type.numeralSmall : type.labelMedium, { color: timed() ? (over() ? colors().ready : colors().upgrading) : colors().textMedium }]}>
          {timed() ? (over() ? "Ready" : duration((props.item.endsAt ?? 0) - props.now)) : status()}
        </Text>
      </View>
    </View>
  );
}

/** One piece of equipment: the list reuses it, so everything reads `item` in a binding. */
function EquipmentRow(props: { item: Upgrade; first: boolean; onOpen: () => void }) {
  const hero = computed(() => props.item.equipment?.hero ?? "");
  const costs = computed(() => (props.item.equipment?.costs ?? []).map((c) => `${amount(c.amount)} ${c.name}`).join(", "));
  return (
    <View style={divider(!props.first)}>
      <View
        role="button"
        accessibilityLabel={`${props.item.name}, level ${props.item.level}${hero() ? `, ${hero()}` : ""}. ${props.item.reason ?? costs()}`}
        onPress={props.onOpen}
        android={ripple()}
        style={[pressRow, { flexDirection: "row", alignItems: "center", gap: 12, minHeight: 80, paddingVertical: 12 }]}
      >
        <Artwork url={props.item.art && artUrl(props.item.art)} size={56} corner={radius.lg} bare />
        <View style={{ flex: 1, gap: 2 }}>
          <Pair
            left={<Text style={[type.titleMedium, { flexShrink: 1, color: colors().textHigh, numberOfLines: 2 }]}>{props.item.name}</Text>}
            right={<Text style={[type.numeralBody, { color: colors().textMedium }]}>{props.item.state === "max" ? "Max" : ""}</Text>}
          />
          <Pair
            left={<Levels item={props.item} />}
            right={<Text style={[type.bodySmall, { flexShrink: 1, color: colors().textMedium }]}>{hero()}</Text>}
          />
          <Ores item={props.item} />
        </View>
        <Icon icon={ChevronRight} size={20} tone="low" />
      </View>
    </View>
  );
}
