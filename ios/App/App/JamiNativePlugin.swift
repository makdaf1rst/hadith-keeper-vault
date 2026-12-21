import Capacitor
import UIKit
import WidgetKit

/// Same method name and payload as the Android JamiNative plugin; the widget extension reads it from the App Group.
@objc(JamiNativePlugin)
public class JamiNativePlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "JamiNativePlugin"
    public let jsName = "JamiNative"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "updateWidgets", returnType: CAPPluginReturnPromise),
    ]

    @objc func updateWidgets(_ call: CAPPluginCall) {
        guard let json = call.getString("json"),
              let data = json.data(using: .utf8),
              (try? JSONSerialization.jsonObject(with: data)) is [String: Any] else {
            call.reject("Widget data is invalid")
            return
        }
        guard let defaults = UserDefaults(suiteName: "group.com.jamialkamil.app") else {
            call.reject("Widget storage is unavailable")
            return
        }
        defaults.set(json, forKey: "widget_state")
        WidgetCenter.shared.reloadAllTimelines()
        call.resolve()
    }
}

/// Registers the app's own plugin and paints the web view with the launch colour so no white shows between splash and first paint.
class JamiViewController: CAPBridgeViewController {
    override func capacitorDidLoad() {
        bridge?.registerPluginInstance(JamiNativePlugin())
    }

    override func viewDidLoad() {
        super.viewDidLoad()
        let paper = UIColor(named: "SplashBackground")
        view.backgroundColor = paper
        webView?.isOpaque = false
        webView?.backgroundColor = paper
        webView?.scrollView.backgroundColor = paper
    }
}
