import { Text, View } from "nsh";
import { Menu, MenuItem } from "nsh/base";
import { EllipsisVertical } from "nsh-icon-lucide";
import { Icon } from "./Icon";
import { colors, radius, type } from "./theme";

/** What a row has no room for. The pages' top bars have buttons instead. */
export function MoreMenu(props: { label?: string; end?: boolean; items: { icon: string; label: string; danger?: boolean; onSelect: () => void }[] }) {
  return (
    <Menu
      presentation="popover"
      align="end"
      popupStyle={{ minWidth: 208, paddingVertical: 8, borderRadius: radius.lg, backgroundColor: colors().surface2 }}
      trigger={
        <View accessible role="button" accessibilityLabel={props.label ?? "More options"} android={{ ripple: { color: colors().surface3, borderless: true, radius: 24 } }} style={{ width: 48, height: 48, alignItems: props.end ? "flex-end" : "center", justifyContent: "center" }}>
          <Icon icon={EllipsisVertical} tone="high" />
        </View>
      }
    >
      <Each of={props.items} key={(i) => i.label}>
        {(i) => (
          <MenuItem
            onSelect={() => i().onSelect()}
            class="active:bg-surface-3"
            style={{ minHeight: 48, flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 16 }}
          >
            <Icon icon={i().icon} size={20} tone={i().danger ? "error" : "medium"} />
            <Text style={[type.bodyMedium, { color: i().danger ? colors().error : colors().textHigh }]}>{i().label}</Text>
          </MenuItem>
        )}
      </Each>
    </Menu>
  );
}
