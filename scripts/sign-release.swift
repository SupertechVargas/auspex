// Signature des publications d'Auspex (Ed25519, CryptoKit). Aucune dépendance.
//
//   swift scripts/sign-release.swift keygen          crée la clé, la range dans le trousseau, affiche la clé publique
//   swift scripts/sign-release.swift sign FICHIER    écrit FICHIER.sig (64 octets)
//   swift scripts/sign-release.swift verify FICHIER  vérifie FICHIER.sig avec la clé publique de app/main.swift
//
// La clé privée reste dans le trousseau macOS (service « auspex-release-signing »). Elle ne doit
// jamais être copiée dans le dépôt ni dans GitHub Actions.
import CryptoKit
import Foundation

let service = "auspex-release-signing", account = "release"

func run(_ args: [String]) -> (Int32, String) {
    let p = Process(), out = Pipe()
    p.executableURL = URL(fileURLWithPath: "/usr/bin/security"); p.arguments = args; p.standardOutput = out
    try? p.run(); p.waitUntilExit()
    return (p.terminationStatus, String(data: out.fileHandleForReading.readDataToEndOfFile(), encoding: .utf8) ?? "")
}
func die(_ m: String) -> Never { FileHandle.standardError.write((m + "\n").data(using: .utf8)!); exit(1) }
func privateKey() -> Curve25519.Signing.PrivateKey {
    let (st, out) = run(["find-generic-password", "-s", service, "-a", account, "-w"])
    guard st == 0, let raw = Data(base64Encoded: out.trimmingCharacters(in: .whitespacesAndNewlines)),
          let k = try? Curve25519.Signing.PrivateKey(rawRepresentation: raw) else { die("Clé introuvable : lance d'abord « keygen ».") }
    return k
}
func publicKeyFromApp() -> String {
    let src = (try? String(contentsOfFile: "app/main.swift", encoding: .utf8)) ?? ""
    guard let r = src.range(of: #"publicKeyB64 = "([A-Za-z0-9+/=]*)""#, options: .regularExpression) else { return "" }
    return String(src[r]).components(separatedBy: "\"")[1]
}

let a = CommandLine.arguments
switch a.count > 1 ? a[1] : "" {
case "keygen":
    if run(["find-generic-password", "-s", service, "-a", account]).0 == 0 { die("Une clé existe déjà dans le trousseau : je ne l'écrase pas.") }
    let k = Curve25519.Signing.PrivateKey()
    guard run(["add-generic-password", "-s", service, "-a", account, "-w", k.rawRepresentation.base64EncodedString()]).0 == 0 else { die("Écriture dans le trousseau refusée.") }
    print("Clé privée rangée dans le trousseau (service \(service)).")
    print("Clé publique à copier dans app/main.swift (Updater.publicKeyB64) :")
    print(k.publicKey.rawRepresentation.base64EncodedString())
case "sign" where a.count == 3:
    guard let data = FileManager.default.contents(atPath: a[2]) else { die("Fichier illisible : \(a[2])") }
    let sig = try privateKey().signature(for: data)
    try sig.write(to: URL(fileURLWithPath: a[2] + ".sig"))
    print("Signé : \(a[2]).sig")
case "verify" where a.count == 3:
    guard let data = FileManager.default.contents(atPath: a[2]), let sig = FileManager.default.contents(atPath: a[2] + ".sig") else { die("Fichier ou signature illisible.") }
    guard let raw = Data(base64Encoded: publicKeyFromApp()), let key = try? Curve25519.Signing.PublicKey(rawRepresentation: raw) else { die("Pas de clé publique dans app/main.swift.") }
    print(key.isValidSignature(sig, for: data) ? "Signature valide." : "SIGNATURE INVALIDE"); exit(key.isValidSignature(sig, for: data) ? 0 : 2)
default:
    die("Usage : swift scripts/sign-release.swift keygen | sign FICHIER | verify FICHIER")
}
