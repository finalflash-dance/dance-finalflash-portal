import Capacitor
import UIKit
import WidgetKit

/// Web からネイティブの部品を動かす窓口 (SPEC.md §2.3.1 / v1.38)。
/// JS 側は lib/native-plugin.ts。
@objc(FFNativePlugin)
final class FFNativePlugin: CAPPlugin, CAPBridgedPlugin {
    let identifier = "FFNativePlugin"
    let jsName = "FFNative"
    let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "setTabBar", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "setHeader", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "setDigest", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "clearDigest", returnType: CAPPluginReturnPromise),
    ]

    private var tabController: NativeTabBar? {
        (bridge?.viewController as? MainViewController)?.tabs
    }

    /// { visible, selected, tabs: [{ id, label, symbol }], tint, dark }
    @objc func setTabBar(_ call: CAPPluginCall) {
        let visible = call.getBool("visible", false)
        let tabs = (call.getArray("tabs", JSObject.self) ?? []).compactMap { object -> NativeTabBar.Tab? in
            guard let id = object["id"] as? String, let label = object["label"] as? String else { return nil }
            return NativeTabBar.Tab(id: id, label: label, symbol: object["symbol"] as? String ?? "circle")
        }
        let selected = call.getString("selected")
        let tint = call.getString("tint").flatMap(UIColor.init(css:))
        let dark = call.getBool("dark", false)

        DispatchQueue.main.async { [weak self] in
            guard let self, let controller = self.tabController else { return call.resolve() }
            controller.onSelect = { [weak self] tab in
                self?.notifyListeners("tabSelect", data: ["id": tab.id])
            }
            if !tabs.isEmpty {
                controller.update(tabs: tabs, selectedId: selected, tint: tint, dark: dark)
            }
            controller.setVisible(visible && !tabs.isEmpty, animated: true)
            call.resolve()
        }
    }

    /// 右上の丸ボタンと戻る (本物の Liquid Glass のボタン。v1.41)
    /// { visible, back: { label } | null, right: [{ id, symbol, label, badge }], dark, tint }
    @objc func setHeader(_ call: CAPPluginCall) {
        let visible = call.getBool("visible", false)
        let back = call.getObject("back")?["label"] as? String
        let right = (call.getArray("right", JSObject.self) ?? []).compactMap { object -> NativeHeader.Item? in
            guard let id = object["id"] as? String else { return nil }
            return NativeHeader.Item(
                id: id,
                symbol: object["symbol"] as? String ?? "circle",
                label: object["label"] as? String ?? id,
                badge: (object["badge"] as? NSNumber)?.intValue ?? 0
            )
        }
        let tint = call.getString("tint").flatMap(UIColor.init(css:))
        let dark = call.getBool("dark", false)
        DispatchQueue.main.async { [weak self] in
            guard let self, let header = (self.bridge?.viewController as? MainViewController)?.header else {
                return call.resolve()
            }
            header.onTap = { [weak self] id in
                self?.notifyListeners("headerTap", data: ["id": id])
            }
            header.update(back: back, right: right, tint: tint, dark: dark)
            header.setVisible(visible && (back != nil || !right.isEmpty), animated: true)
            call.resolve()
        }
    }

    /// GET /api/app/digest の結果をウィジェットに渡す
    @objc func setDigest(_ call: CAPPluginCall) {
        guard let object = call.getObject("digest"),
              let data = try? JSONSerialization.data(withJSONObject: object),
              let digest = try? JSONDecoder().decode(Digest.self, from: data)
        else {
            return call.reject("予定を読めませんでした")
        }
        DigestStore.save(digest)
        WidgetCenter.shared.reloadAllTimelines()
        call.resolve()
    }

    /// ログアウトしたら消す (ウィジェットに前の人の予定を残さない)
    @objc func clearDigest(_ call: CAPPluginCall) {
        DigestStore.clear()
        WidgetCenter.shared.reloadAllTimelines()
        call.resolve()
    }
}
