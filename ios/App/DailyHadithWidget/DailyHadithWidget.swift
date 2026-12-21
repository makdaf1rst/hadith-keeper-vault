import SwiftUI
import WidgetKit

// Manuscript palette, same values as the Android widgets (colors.xml and values-night).
private func dynamic(_ light: UInt32, _ dark: UInt32) -> Color {
    Color(UIColor { traits in
        let value = traits.userInterfaceStyle == .dark ? dark : light
        return UIColor(
            red: CGFloat((value >> 16) & 0xFF) / 255,
            green: CGFloat((value >> 8) & 0xFF) / 255,
            blue: CGFloat(value & 0xFF) / 255,
            alpha: 1
        )
    })
}

private enum Palette {
    static let paper = dynamic(0xF3EEE2, 0x111613)
    static let ink = dynamic(0x1A231C, 0xE7E1D2)
    static let ink2 = dynamic(0x465047, 0xB4B0A2)
    static let brand = dynamic(0x1F4530, 0x9DC4A8)
    static let gold = dynamic(0x9A6B24, 0xD4AD6A)
}

// MARK: - Shared reader state (written by JamiNativePlugin into the App Group)

private struct ReaderState {
    var bengali = false
    var historyNumber: Int?
    var historyBook: String?
    var practice: [String: Any]?

    static func load() -> ReaderState {
        var state = ReaderState()
        let raw = UserDefaults(suiteName: "group.com.jamialkamil.app")?.string(forKey: "widget_state")
        if let raw, let object = try? JSONSerialization.jsonObject(with: Data(raw.utf8)) as? [String: Any] {
            state.bengali = (object["language"] as? String) == "bn"
            if let history = object["history"] as? [String: Any] {
                state.historyNumber = (history["number"] as? NSNumber)?.intValue
                state.historyBook = (history["bookTitle"] as? String)?.trimmingCharacters(in: .whitespaces)
            }
            state.practice = object["practice"] as? [String: Any]
        } else {
            // Before the app has ever synced: follow the phone's language
            state.bengali = Locale.preferredLanguages.first?.lowercased().hasPrefix("bn") == true
        }
        return state
    }
}

private func digits(_ number: Int, _ bengali: Bool) -> String {
    let value = String(number)
    guard bengali else { return value }
    let map: [Character: Character] = ["0": "০", "1": "১", "2": "২", "3": "৩", "4": "৪", "5": "৫", "6": "৬", "7": "৭", "8": "৮", "9": "৯"]
    return String(value.map { map[$0] ?? $0 })
}

private func dayKey(_ date: Date) -> String {
    let formatter = DateFormatter()
    formatter.locale = Locale(identifier: "en_US_POSIX")
    formatter.dateFormat = "yyyy-MM-dd"
    return formatter.string(from: date)
}

// MARK: - Common look

private struct WidgetFrame: View {
    let title: String
    let headline: String
    let reference: String
    var headlineSize: CGFloat = 23
    var headlineLines = 2
    var serifBody = true

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            Text(title)
                .font(.system(size: 11, weight: .semibold))
                .tracking(0.5)
                .foregroundStyle(Palette.brand)
                .lineLimit(1)
            Text(headline)
                .font(.system(size: headlineSize, design: serifBody ? .serif : .default))
                .foregroundStyle(Palette.ink)
                .lineLimit(headlineLines)
                .minimumScaleFactor(0.7)
                .frame(maxHeight: .infinity, alignment: .leading)
            Text(reference)
                .font(.system(size: 12))
                .foregroundStyle(Palette.ink2)
                .lineLimit(1)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }
}

private extension View {
    @ViewBuilder func manuscriptBackground() -> some View {
        if #available(iOSApplicationExtension 17.0, *) {
            containerBackground(Palette.paper, for: .widget)
        } else {
            padding(16).background(Palette.paper)
        }
    }
}

// MARK: - Hadith of the day

private struct Hadith: Codable {
    let n: Int
    let en: String
    let bn: String
}

private struct HadithEntry: TimelineEntry {
    let date: Date
    let hadith: Hadith
    let bengali: Bool
}

private struct HadithProvider: TimelineProvider {
    private let fallback = Hadith(n: 1, en: "Actions are only by intentions.", bn: "নিশ্চয়ই সকল কাজ নিয়তের উপর নির্ভরশীল।")

    private func entry(for date: Date) -> HadithEntry {
        let data = Bundle.main.url(forResource: "daily-hadith", withExtension: "json")
            .flatMap { try? Data(contentsOf: $0) }
        let hadiths = data.flatMap { try? JSONDecoder().decode([Hadith].self, from: $0) } ?? [fallback]
        let day = Calendar.current.ordinality(of: .day, in: .year, for: date) ?? 1
        return HadithEntry(date: date, hadith: hadiths[(day - 1) % hadiths.count], bengali: ReaderState.load().bengali)
    }

    func placeholder(in context: Context) -> HadithEntry { entry(for: Date()) }
    func getSnapshot(in context: Context, completion: @escaping (HadithEntry) -> Void) { completion(entry(for: Date())) }
    func getTimeline(in context: Context, completion: @escaping (Timeline<HadithEntry>) -> Void) {
        let now = Date()
        let midnight = Calendar.current.nextDate(after: now, matching: DateComponents(hour: 0, minute: 0), matchingPolicy: .nextTime) ?? now.addingTimeInterval(86_400)
        completion(Timeline(entries: [entry(for: now)], policy: .after(midnight)))
    }
}

private struct HadithWidgetView: View {
    @Environment(\.widgetFamily) private var family
    let entry: HadithEntry

    var body: some View {
        WidgetFrame(
            title: entry.bengali ? "দৈনিক হাদিস" : "DAILY HADITH",
            headline: entry.bengali ? entry.hadith.bn : entry.hadith.en,
            reference: entry.bengali ? "হাদিস \(digits(entry.hadith.n, true))" : "Hadith \(entry.hadith.n)",
            headlineSize: family == .systemSmall ? 14 : 16,
            headlineLines: family == .systemSmall ? 6 : 5
        )
        .manuscriptBackground()
        .widgetURL(URL(string: "jamialkamil://hadith/\(entry.hadith.n)"))
    }
}

struct DailyHadithWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "DailyHadithWidget", provider: HadithProvider()) { entry in
            HadithWidgetView(entry: entry)
        }
        .configurationDisplayName("Hadith of the day")
        .description("A hadith from Jāmiʿ al-Kāmil each day.")
        .supportedFamilies([.systemSmall, .systemMedium])
    }
}

// MARK: - Shared state timeline (Continue reading, Today's reading)

private struct StateEntry: TimelineEntry {
    let date: Date
    let state: ReaderState
}

private struct StateProvider: TimelineProvider {
    func placeholder(in context: Context) -> StateEntry { StateEntry(date: Date(), state: ReaderState.load()) }
    func getSnapshot(in context: Context, completion: @escaping (StateEntry) -> Void) {
        completion(StateEntry(date: Date(), state: ReaderState.load()))
    }
    func getTimeline(in context: Context, completion: @escaping (Timeline<StateEntry>) -> Void) {
        let now = Date()
        // "Today" rolls over at midnight; the app also reloads timelines whenever reading changes.
        let midnight = Calendar.current.nextDate(after: now, matching: DateComponents(hour: 0, minute: 1), matchingPolicy: .nextTime) ?? now.addingTimeInterval(86_400)
        completion(Timeline(entries: [StateEntry(date: now, state: ReaderState.load())], policy: .after(midnight)))
    }
}

// MARK: - Continue reading

private struct ContinueWidgetView: View {
    @Environment(\.widgetFamily) private var family
    let entry: StateEntry

    var body: some View {
        let bn = entry.state.bengali
        let number = entry.state.historyNumber ?? 0
        let book = entry.state.historyBook ?? ""
        let headline = number > 0
            ? (book.isEmpty ? (bn ? "সর্বশেষ পড়া হাদিস" : "Your last-read hadith") : book)
            : (bn ? "একটি হাদিস খুলে পড়া শুরু করুন" : "Open a hadith to begin reading")
        let reference = number > 0 ? (bn ? "হাদিস \(digits(number, true))" : "Hadith \(number)") : "Jāmiʿ al-Kāmil"
        WidgetFrame(
            title: bn ? "পড়া চালিয়ে যান" : "CONTINUE READING",
            headline: headline,
            reference: reference,
            headlineSize: family == .systemSmall ? 19 : 24,
            headlineLines: 3
        )
        .manuscriptBackground()
        .widgetURL(URL(string: number > 0 ? "jamialkamil://hadith/\(number)" : "jamialkamil://home"))
    }
}

struct ContinueReadingWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "ContinueReadingWidget", provider: StateProvider()) { entry in
            ContinueWidgetView(entry: entry)
        }
        .configurationDisplayName("Continue reading")
        .description("Jump back to the hadith you read last.")
        .supportedFamilies([.systemSmall, .systemMedium])
    }
}

// MARK: - Today's reading

private struct TodayWidgetView: View {
    @Environment(\.widgetFamily) private var family
    let entry: StateEntry

    private var summary: (headline: String, reference: String, url: String) {
        let bn = entry.state.bengali
        guard let practice = entry.state.practice, (practice["on"] as? Bool) ?? true else {
            return (
                bn ? "দৈনিক পাঠ বন্ধ" : "Daily reading is off",
                bn ? "সেটিংসে একটি অংশ বেছে নিন" : "Choose a portion in Settings",
                "jamialkamil://settings"
            )
        }
        let today = practice["today"] as? [String: Any]
        let currentDay = (today?["day"] as? String) == dayKey(Date())
        let portion = (practice["portion"] as? String) ?? "1"
        let minutes = portion == "10m"
        let goal = minutes ? 10 : (Int(portion) ?? 1)
        var progress = 0
        if currentDay {
            progress = minutes
                ? max(0, ((today?["seconds"] as? NSNumber)?.intValue ?? 0) / 60)
                : ((today?["hadiths"] as? [Any])?.count ?? 0)
        }
        progress = min(progress, goal)
        let month = String(dayKey(Date()).prefix(8))
        let monthDays = ((practice["days"] as? [String]) ?? []).filter { $0.hasPrefix(month) }.count
        let headline = "\(digits(progress, bn)) / \(digits(goal, bn))" + (minutes ? (bn ? " মিনিট" : " min") : "")
        let reference = bn
            ? "এই মাসে \(digits(monthDays, true)) দিন পড়া হয়েছে"
            : "\(monthDays) \(monthDays == 1 ? "day" : "days") read this month"
        return (headline, reference, "jamialkamil://home")
    }

    var body: some View {
        let bn = entry.state.bengali
        WidgetFrame(
            title: bn ? "আজকের পাঠ" : "TODAY’S READING",
            headline: summary.headline,
            reference: summary.reference,
            headlineSize: family == .systemSmall ? 26 : 32,
            headlineLines: 1
        )
        .manuscriptBackground()
        .widgetURL(URL(string: summary.url))
    }
}

struct TodayReadingWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "TodayReadingWidget", provider: StateProvider()) { entry in
            TodayWidgetView(entry: entry)
        }
        .configurationDisplayName("Today’s reading")
        .description("Today’s portion and the days you have read this month.")
        .supportedFamilies([.systemSmall, .systemMedium])
    }
}

@main
struct JamiWidgets: WidgetBundle {
    var body: some Widget {
        DailyHadithWidget()
        ContinueReadingWidget()
        TodayReadingWidget()
    }
}
