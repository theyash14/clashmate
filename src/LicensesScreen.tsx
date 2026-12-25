import { computed, List, safeArea, Scroll, Text } from "nsh";
import { Group, SettingRow } from "./controls";
import { licenses, licenseTexts } from "./data";
import { SubPage } from "./SubPage";
import { colors, type } from "./theme";
import { gutter } from "./layout";

const OWN = [
  { id: "lucide", title: "Lucide icons", detail: "ISC License, with MIT for the Feather icons" },
  { id: "geist", title: "Geist font", detail: "SIL Open Font License 1.1" },
  { id: "shadcn-nsh", title: "shadcn-nsh", detail: "MIT License" },
];

/** The licenses of the open-source work in the app; each opens its full text. */
export function LicensesScreen(props: { onBack: () => void; onOpen: (id: string) => void }) {
  return (
    <SubPage title="Open-source licenses" onBack={props.onBack}>
      <Scroll
        style={{ flex: 1 }}
        contentStyle={{ paddingHorizontal: gutter(720), paddingTop: 8, paddingBottom: 32 + safeArea().bottom, gap: 24 }}
      >
        <Group title="Design">
          <Each of={OWN}>{(l) => <SettingRow title={l().title} detail={l().detail} onPress={() => props.onOpen(l().id)} />}</Each>
        </Group>
        <Group title="Native Shell, QuickJS, SQLite and Rust libraries">
          <Each of={licenses()}>
            {(l) => (
              <SettingRow
                title={l().title}
                detail={`${l().packages} ${l().packages === 1 ? "package" : "packages"}`}
                onPress={() => props.onOpen(l().id)}
              />
            )}
          </Each>
        </Group>
      </Scroll>
    </SubPage>
  );
}

/** The full texts of one license, each under what it is for. */
export function LicenseScreen(props: { id: string; onBack: () => void }) {
  const title = computed(() => [...OWN, ...licenses()].find((l) => l.id === props.id)?.title ?? "License");
  // By paragraph, so that the list draws only what is in view; the lines wrap to the screen.
  const rows = computed(() =>
    licenseTexts(props.id).flatMap(({ packages, text }, i) => [
      { key: `${i}`, heading: true, text: packages },
      ...text
        .split(/\n\s*\n/)
        .map((p) => p.replace(/[-=*_]{5,}/g, "").replace(/\s+/g, " ").trim())
        .filter(Boolean)
        .map((p, n) => ({ key: `${i}-${n}`, heading: false, text: p })),
    ]),
  );
  return (
    <SubPage title={title()} onBack={props.onBack}>
      <List
        testID="license"
        each={rows()}
        keyExtractor={(r) => r.key}
        estimatedItemSize={64}
        style={{ flex: 1 }}
        contentStyle={{ paddingHorizontal: gutter(720), paddingBottom: 32 + safeArea().bottom }}
      >
        {(row) => (
          <Text
            role={row().heading ? "header" : undefined}
            style={[
              row().heading ? type.titleSmall : type.bodySmall,
              { paddingTop: row().heading ? 24 : 8, color: row().heading ? colors().textHigh : colors().textMedium },
            ]}
          >
            {row().text}
          </Text>
        )}
      </List>
    </SubPage>
  );
}
