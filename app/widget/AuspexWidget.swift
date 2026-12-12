// Widgets du bureau et du Centre de notifications pour Auspex (WidgetKit).
// Le widget est isolé par macOS (bac à sable) : il ne lit que /api/widget, quelques chiffres en lecture
// seule servis par Auspex sur 127.0.0.1. macOS décide du rythme de mise à jour (en général toutes les
// quelques minutes) : ce n'est pas du temps réel, la fenêtre d'Auspex reste là pour ça.
import SwiftUI
import WidgetKit

struct Reading: Codable {
    var cpu_temp: Double?, gpu_temp: Double?, cpu: Double?
    var mem_pressure: Double?, mem_level: Double?, mem_used: Double?, mem_total: Double?
    var disk_free: Double?, disk_total: Double?, power: Double?, battery: Double?, alerts: Double?
}

struct Entry: TimelineEntry {
    let date: Date
    let r: Reading?
}

func fr() -> Bool { (Locale.preferredLanguages.first ?? "fr").hasPrefix("fr") }
func L(_ f: String, _ e: String) -> String { fr() ? f : e }

struct Provider: TimelineProvider {
    static let sample = Reading(cpu_temp: 48, gpu_temp: 42, cpu: 0.12, mem_pressure: 34, mem_level: 0,
                                mem_used: 5.6e9, mem_total: 8.6e9, disk_free: 85e9, disk_total: 245e9,
                                power: 4.2, battery: 76, alerts: 0)
    func placeholder(in context: Context) -> Entry { Entry(date: Date(), r: Self.sample) }
    func getSnapshot(in context: Context, completion: @escaping (Entry) -> Void) {
        if context.isPreview { return completion(Entry(date: Date(), r: Self.sample)) }
        fetch { completion(Entry(date: Date(), r: $0)) }
    }
    func getTimeline(in context: Context, completion: @escaping (Timeline<Entry>) -> Void) {
        fetch { r in
            completion(Timeline(entries: [Entry(date: Date(), r: r)], policy: .after(Date().addingTimeInterval(r == nil ? 120 : 300))))
        }
    }
    func fetch(_ done: @escaping (Reading?) -> Void) {
        var req = URLRequest(url: URL(string: "http://127.0.0.1:8765/api/widget")!, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 4)
        req.setValue("127.0.0.1:8765", forHTTPHeaderField: "Host")
        URLSession.shared.dataTask(with: req) { data, resp, _ in
            guard (resp as? HTTPURLResponse)?.statusCode == 200, let data = data else { return done(nil) }
            done(try? JSONDecoder().decode(Reading.self, from: data))
        }.resume()
    }
}

// ---------------------------------------------------------------- dessin
let blue = Color(red: 0.18, green: 0.33, blue: 0.83)
func level(_ v: Double?, warn: Double, crit: Double) -> Color {
    guard let v = v else { return .secondary }
    return v >= crit ? .red : v >= warn ? .orange : .green
}

struct Ring: View {
    let value: Double?        // 0…1
    let color: Color
    let text: String
    let label: String
    var body: some View {
        VStack(spacing: 4) {
            ZStack {
                Circle().trim(from: 0, to: 0.75).rotation(.degrees(135))
                    .stroke(Color.secondary.opacity(0.2), style: StrokeStyle(lineWidth: 7, lineCap: .round))
                Circle().trim(from: 0, to: 0.75 * min(max(value ?? 0, 0), 1)).rotation(.degrees(135))
                    .stroke(color, style: StrokeStyle(lineWidth: 7, lineCap: .round))
                Text(text).font(.system(size: 15, weight: .semibold, design: .rounded)).monospacedDigit()
                    .minimumScaleFactor(0.6).lineLimit(1).padding(.horizontal, 6)
            }
            Text(label).font(.system(size: 10, weight: .medium)).foregroundStyle(.secondary).lineLimit(1)
        }
    }
}

struct Bar: View {
    let label: String, value: Double?, text: String, color: Color
    var body: some View {
        VStack(alignment: .leading, spacing: 3) {
            HStack {
                Text(label).font(.system(size: 11, weight: .medium)).foregroundStyle(.secondary)
                Spacer()
                Text(text).font(.system(size: 11, weight: .semibold)).monospacedDigit()
            }
            GeometryReader { g in
                ZStack(alignment: .leading) {
                    Capsule().fill(Color.secondary.opacity(0.2))
                    Capsule().fill(color).frame(width: g.size.width * min(max(value ?? 0, 0), 1))
                }
            }.frame(height: 6)
        }
    }
}

func n(_ v: Double?, _ suffix: String, _ d: Int = 0) -> String {
    guard let v = v else { return "—" }
    let f = NumberFormatter(); f.minimumFractionDigits = d; f.maximumFractionDigits = d
    f.locale = Locale(identifier: fr() ? "fr_FR" : "en_US")
    return (f.string(from: NSNumber(value: v)) ?? "—") + suffix
}
let GB = fr() ? " Go" : " GB"

struct Header: View {
    let r: Reading?
    var body: some View {
        HStack(spacing: 5) {
            Image(systemName: "cpu").font(.system(size: 11, weight: .semibold)).foregroundStyle(blue)
            Text("Auspex").font(.system(size: 12, weight: .semibold))
            Spacer()
            if r == nil {
                Text(L("hors ligne", "offline")).font(.system(size: 10)).foregroundStyle(.secondary)
            } else if (r?.alerts ?? 0) > 0 {
                Image(systemName: "exclamationmark.triangle.fill").font(.system(size: 11)).foregroundStyle(.orange)
            } else {
                Circle().fill(.green).frame(width: 6, height: 6)
            }
        }
    }
}

struct WidgetView: View {
    @Environment(\.widgetFamily) var family
    let e: Entry
    var body: some View {
        let r = e.r
        let temp = Ring(value: r?.cpu_temp.map { ($0 - 20) / 90 }, color: level(r?.cpu_temp, warn: 85, crit: 95),
                        text: n(r?.cpu_temp, "°"), label: L("Processeur", "CPU"))
        let mem = Ring(value: r?.mem_pressure.map { $0 / 100 }, color: [Color.green, .orange, .red][min(Int(r?.mem_level ?? 0), 2)],
                       text: n(r?.mem_pressure, " %"), label: L("Mémoire", "Memory"))
        let usedPct = (r?.disk_total).flatMap { t in r?.disk_free.map { 1 - $0 / t } }
        let ssd = Ring(value: usedPct, color: level(usedPct.map { $0 * 100 }, warn: 85, crit: 95),
                       text: n(r?.disk_free.map { $0 / 1e9 }, ""), label: L("Go libres", "GB free"))
        let power = Ring(value: r?.power.map { $0 / 35 }, color: blue, text: n(r?.power, " W", 1), label: L("Conso.", "Power"))
        VStack(alignment: .leading, spacing: 10) {
            Header(r: r)
            switch family {
            case .systemSmall:
                HStack(spacing: 8) { temp; mem }
            case .systemMedium:
                HStack(spacing: 10) { temp; mem; ssd; power }
            default:
                HStack(spacing: 10) { temp; mem; ssd; power }
                VStack(spacing: 9) {
                    Bar(label: L("Processeur utilisé", "CPU in use"), value: r?.cpu, text: n(r?.cpu.map { $0 * 100 }, " %"), color: blue)
                    Bar(label: L("RAM", "RAM"), value: (r?.mem_total).flatMap { t in r?.mem_used.map { $0 / t } },
                        text: n(r?.mem_used.map { $0 / 1.073741824e9 }, "", 1) + " / " + n(r?.mem_total.map { $0 / 1.073741824e9 }, GB),
                        color: .teal)
                    Bar(label: L("GPU", "GPU"), value: r?.gpu_temp.map { ($0 - 20) / 90 }, text: n(r?.gpu_temp, " °C"),
                        color: level(r?.gpu_temp, warn: 85, crit: 95))
                    if let b = r?.battery {
                        Bar(label: L("Batterie", "Battery"), value: b / 100, text: n(b, " %"), color: b < 20 ? .orange : .green)
                    }
                }
            }
            if r == nil && family != .systemSmall {
                Text(L("Ouvre Auspex pour voir les mesures.", "Open Auspex to see readings.")).font(.system(size: 10)).foregroundStyle(.secondary)
            }
        }
        .containerBackground(for: .widget) { Color.clear }
    }
}

struct AuspexWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "io.github.supertechvargas.auspex.status", provider: Provider()) { WidgetView(e: $0) }
            .configurationDisplayName("Auspex")
            .description(L("Température, mémoire, stockage et consommation de ton Mac.", "Your Mac's temperature, memory, storage and power."))
            .supportedFamilies([.systemSmall, .systemMedium, .systemLarge])
    }
}

@main
struct AuspexWidgets: WidgetBundle {
    var body: some Widget { AuspexWidget() }
}
