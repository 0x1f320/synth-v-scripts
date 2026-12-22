export function textBox(value: WidgetValue, width = 1): SVPanelWidget {
  return { type: "TextBox", value, width };
}
