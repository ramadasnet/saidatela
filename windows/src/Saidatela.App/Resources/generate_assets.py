"""Regenerate Android-derived translations, typed accessors and the dependency-free shield icon."""
from pathlib import Path
import re
import struct
import zlib
import xml.etree.ElementTree as ET

HERE = Path(__file__).resolve().parent
REPO = HERE.parents[3]
EXTRA = {
    "app_name": ("Saidatela", "Saidatela", "Saidatela"),
    "language_label": ("Language", "Sprache", "Idioma"),
    "language_system": ("System default", "Systemstandard", "Padrão do sistema"),
    "language_en": ("English", "English", "English"),
    "language_de": ("Deutsch", "Deutsch", "Deutsch"),
    "language_pt": ("Português (Brasil)", "Português (Brasil)", "Português (Brasil)"),
    "tray_open": ("Open Saidatela", "Saidatela öffnen", "Abrir Saidatela"),
    "tray_exit": ("Exit", "Beenden", "Sair"),
    "service_unavailable_title": ("Saidatela service is not running", "Der Saidatela-Dienst läuft nicht", "O serviço do Saidatela não está em execução"),
    "service_unavailable_text": ("We’ll reconnect automatically. If this continues, ask a guardian to check the Saidatela service in Windows Services.", "Die Verbindung wird automatisch wiederhergestellt. Falls das anhält, bitte deine Erziehungsberechtigten, den Saidatela-Dienst in den Windows-Diensten zu prüfen.", "A conexão será restabelecida automaticamente. Se isso continuar, peça a um responsável para verificar o serviço do Saidatela nos Serviços do Windows."),
    "service_connecting": ("Connecting to Saidatela…", "Verbindung zu Saidatela…", "Conectando ao Saidatela…"),
    "service_reconnecting": ("Reconnecting automatically…", "Verbindung wird wiederhergestellt…", "Reconectando automaticamente…"),
    "service_running": ("Service is running", "Dienst wird ausgeführt", "Serviço em execução"),
    "setup_title": ("Set up protection", "Schutz einrichten", "Configurar proteção"),
    "setup_subtitle": ("A quick check before you start. Location and notifications are optional.", "Eine kurze Prüfung vor dem Start. Standort und Benachrichtigungen sind optional.", "Uma verificação rápida antes de começar. Localização e notificações são opcionais."),
    "setup_account_title": ("Standard Windows account", "Windows-Standardkonto", "Conta padrão do Windows"),
    "setup_account_text": ("The child must use a standard (non-administrator) Windows account. Administrator accounts are not restricted and do not count screen time.", "Das Kind muss ein Windows-Standardkonto ohne Administratorrechte verwenden. Administratorkonten werden nicht eingeschränkt und ihre Bildschirmzeit wird nicht gezählt.", "A criança deve usar uma conta padrão do Windows, sem privilégios de administrador. Contas de administrador não são restritas e não contam tempo de tela."),
    "setup_account_ok": ("Standard account · ready", "Standardkonto · bereit", "Conta padrão · pronta"),
    "setup_account_admin": ("Administrator account · not protected", "Administratorkonto · nicht geschützt", "Conta de administrador · sem proteção"),
    "setup_location_text": ("Enable Windows location services so guardians can request this device’s location.", "Aktiviere die Windows-Positionsdienste, damit Erziehungsberechtigte den Standort dieses Geräts anfragen können.", "Ative os serviços de localização do Windows para que os responsáveis possam solicitar a localização deste dispositivo."),
    "setup_optional": ("Optional", "Optional", "Opcional"),
    "setup_open_settings": ("Open settings", "Einstellungen öffnen", "Abrir configurações"),
    "setup_location_on": ("Location services are on", "Positionsdienste sind aktiviert", "Serviços de localização ativados"),
    "setup_location_off": ("Check location settings", "Standorteinstellungen prüfen", "Verificar configurações de localização"),
    "pairing_subtitle": ("Enter the 10-character code shown in the guardian dashboard.", "Gib den 10-stelligen Code aus dem Dashboard der Erziehungsberechtigten ein.", "Digite o código de 10 caracteres exibido no painel dos responsáveis."),
    "pairing_advanced": ("Advanced", "Erweitert", "Avançado"),
    "pairing_server_label": ("Server address", "Serveradresse", "Endereço do servidor"),
    "pairing_device_label": ("Device name", "Gerätename", "Nome do dispositivo"),
    "pairing_invalid_server": ("Enter a valid HTTPS server address.", "Gib eine gültige HTTPS-Serveradresse ein.", "Digite um endereço de servidor HTTPS válido."),
    "home_incomplete_text": ("Protection needs attention. Review the Windows setup check with a guardian.", "Der Schutz benötigt Aufmerksamkeit. Prüfe die Windows-Einrichtung mit deinen Erziehungsberechtigten.", "A proteção precisa de atenção. Revise a configuração do Windows com um responsável."),
    "home_fix_permissions": ("Review setup", "Einrichtung prüfen", "Revisar configuração"),
    "parent_permissions_review": ("Review setup", "Einrichtung prüfen", "Revisar configuração"),
    "parent_permissions_text": ("Review the service, account, location and notification settings.", "Prüfe Dienst, Konto, Standort und Benachrichtigungseinstellungen.", "Revise as configurações do serviço, da conta, da localização e das notificações."),
    "parent_session_expired": ("Your guardian session expired. Please unlock again.", "Deine Sitzung im Erziehungsberechtigtenbereich ist abgelaufen. Bitte entsperre erneut.", "Sua sessão de responsável expirou. Desbloqueie novamente."),
    "error_service": ("Could not reach the Saidatela service. It will reconnect automatically.", "Der Saidatela-Dienst ist nicht erreichbar. Die Verbindung wird automatisch wiederhergestellt.", "Não foi possível conectar ao serviço do Saidatela. A conexão será restabelecida automaticamente."),
    "error_generic": ("Something went wrong. Please try again.", "Etwas ist schiefgelaufen. Bitte versuche es erneut.", "Algo deu errado. Tente novamente."),
    "error_location_denied": ("Location access was denied.", "Der Standortzugriff wurde verweigert.", "O acesso à localização foi negado."),
    "loading_value": ("…", "…", "…"),
    "setup_complete": ("Ready", "Bereit", "Pronto"),
    "protection_reactivate": ("Resume protection", "Schutz fortsetzen", "Retomar proteção"),
    "error_location_unavailable": ("Location is unavailable.", "Der Standort ist nicht verfügbar.", "A localização não está disponível."),
    "permissions_continue_anyway": ("Continue anyway", "Trotzdem fortfahren", "Continuar mesmo assim"),
    "permissions_review": ("Review permissions", "Berechtigungen prüfen", "Revisar permissões"),
    "setup_notifications_on": ("Notifications are on", "Benachrichtigungen sind aktiviert", "Notificações ativadas"),
    "setup_notifications_off": ("Check notification settings", "Benachrichtigungseinstellungen prüfen", "Verificar configurações de notificação"),
    "permission_consequence_location": ("Guardians cannot request this device’s location.", "Erziehungsberechtigte können den Standort dieses Geräts nicht anfragen.", "Os responsáveis não podem solicitar a localização deste dispositivo."),
    "permission_consequence_notifications": ("Time warnings and extra-time alerts may not appear; notification settings or Focus Assist can suppress them.", "Warnungen zu Restzeit und Extrazeit erscheinen eventuell nicht; Benachrichtigungseinstellungen oder die Fokus-Assistenz können sie unterdrücken.", "Avisos de tempo restante e de tempo extra podem não aparecer; as configurações de notificação ou a Assistência de foco podem suprimi-los."),
    "permission_consequence_standard_account": ("This account is an administrator: screen time and app blocking do not apply.", "Dieses Konto ist ein Administratorkonto: Bildschirmzeit und App-Sperren greifen nicht.", "Esta conta é de administrador: o tempo de tela e o bloqueio de apps não se aplicam."),
    # Windows-only plural (the Android app no longer uses it).
    "duration_minutes_long_one": ("{0} minute", "{0} Minute", "{0} minuto"),
    "duration_minutes_long_other": ("{0} minutes", "{0} Minuten", "{0} minutos"),
    "bonus_title": ("Time bonuses", "Zeitboni", "Bônus de tempo"),
    "bonus_status_week": ("{0} of {1} left this week · {2} more today", "Noch {0} von {1} in dieser Woche · heute noch {2}", "{0} de {1} restantes nesta semana · mais {2} hoje"),
    "bonus_status_month": ("{0} of {1} left this month · {2} more today", "Noch {0} von {1} in diesem Monat · heute noch {2}", "{0} de {1} restantes neste mês · mais {2} hoje"),
    "bonus_use": ("Use a time bonus (+{0} min)", "Zeitbonus einlösen (+{0} Min.)", "Usar um bônus de tempo (+{0} min)"),
    "bonus_used_up_week": ("All time bonuses of this week are used.", "Alle Zeitboni dieser Woche sind aufgebraucht.", "Todos os bônus de tempo desta semana foram usados."),
    "bonus_used_up_month": ("All time bonuses of this month are used.", "Alle Zeitboni dieses Monats sind aufgebraucht.", "Todos os bônus de tempo deste mês foram usados."),
    "bonus_daily_limit": ("Daily limit reached. More bonuses tomorrow.", "Tageslimit erreicht. Morgen gibt es wieder Zeitboni.", "Limite diário atingido. Mais bônus amanhã."),
    "bonus_no_requests_week": ("You used all your time bonuses this week, so you cannot ask for more time until next week.", "Du hast alle Zeitboni dieser Woche verbraucht. Deshalb kannst du erst nächste Woche wieder um mehr Zeit bitten.", "Você usou todos os seus bônus de tempo desta semana, então não pode pedir mais tempo até a próxima semana."),
    "bonus_no_requests_month": ("You used all your time bonuses this month, so you cannot ask for more time until next month.", "Du hast alle Zeitboni dieses Monats verbraucht. Deshalb kannst du erst nächsten Monat wieder um mehr Zeit bitten.", "Você usou todos os seus bônus de tempo deste mês, então não pode pedir mais tempo até o próximo mês."),
    "bonus_home_week": ("Time bonuses: {0} of {1} left this week", "Zeitboni: noch {0} von {1} in dieser Woche", "Bônus de tempo: {0} de {1} restantes nesta semana"),
    "bonus_home_month": ("Time bonuses: {0} of {1} left this month", "Zeitboni: noch {0} von {1} in diesem Monat", "Bônus de tempo: {0} de {1} restantes neste mês"),
}

def android_text(element):
    text = "".join(element.itertext()).replace('\\"', '"').replace("\\'", "'").replace("\\n", "\n")
    return re.sub(r"%(\d+)\$(0?\d*)[ds]", lambda m: "{" + str(int(m[1]) - 1) + (":D" + str(int(m[2])) if m[2] else "") + "}", text)

for index, (folder, suffix) in enumerate((("values", ""), ("values-de", ".de"), ("values-pt-rBR", ".pt-BR"))):
    source = ET.parse(REPO / "android/app/src/main/res" / folder / "strings.xml").getroot()
    values = {node.attrib["name"]: android_text(node) for node in source.findall("string")}
    for node in source.findall("plurals"):
        for item in node.findall("item"):
            if item.attrib["quantity"] in ("one", "other"):
                values[node.attrib["name"] + "_" + item.attrib["quantity"]] = android_text(item)
    values.update({key: translations[index] for key, translations in EXTRA.items()})
    root = ET.Element("root")
    for key, val in (("resmimetype", "text/microsoft-resx"), ("version", "2.0"), ("reader", "System.Resources.ResXResourceReader, System.Windows.Forms"), ("writer", "System.Resources.ResXResourceWriter, System.Windows.Forms")):
        ET.SubElement(ET.SubElement(root, "resheader", name=key), "value").text = val
    for key, val in sorted(values.items()):
        ET.SubElement(ET.SubElement(root, "data", {"name": key, "{http://www.w3.org/XML/1998/namespace}space": "preserve"}), "value").text = val
    ET.indent(root, space="  ")
    ET.ElementTree(root).write(HERE / f"Strings{suffix}.resx", encoding="utf-8", xml_declaration=True)
    if index == 0:
        props = "\n".join(f'    public string {key} => this["{key}"];' for key in sorted(values))
        (HERE / "Strings.Properties.cs").write_text("// Generated by generate_assets.py.\nnamespace Saidatela.App.Resources;\n\npublic sealed partial class Strings\n{\n" + props + "\n}\n", encoding="utf-8")

def inside(x, y, points):
    hit = False
    for (a, b), (c, d) in zip(points, points[1:] + points[:1]):
        if (b > y) != (d > y) and x < (c - a) * (y - b) / (d - b) + a:
            hit = not hit
    return hit

def chunk(kind, data):
    return struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data))

images = []
shield = [(0.5, .04), (.91, .19), (.87, .61), (.74, .82), (.5, .97), (.26, .82), (.13, .61), (.09, .19)]
check = [(.29, .47), (.39, .59), (.68, .31), (.76, .39), (.39, .76), (.21, .55)]
for size in (16, 24, 32, 48, 64, 128, 256):
    pixels = bytearray()
    for y in range(size):
        pixels.append(0)
        for x in range(size):
            samples = []
            for dy in (.125, .375, .625, .875):
                for dx in (.125, .375, .625, .875):
                    u, v = (x + dx) / size, (y + dy) / size
                    samples.append((255, 255, 255, 255) if inside(u, v, check) else (30, 94, 255, 255) if inside(u, v, shield) else (0, 0, 0, 0))
            alpha = sum(s[3] for s in samples)
            pixels.extend([round(sum(s[k] * s[3] for s in samples) / alpha) if alpha else 0 for k in range(3)] + [round(alpha / 16)])
    png = b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", size, size, 8, 6, 0, 0, 0)) + chunk(b"IDAT", zlib.compress(pixels)) + chunk(b"IEND", b"")
    images.append((size, png))
offset = 6 + 16 * len(images)
entries = bytearray(struct.pack("<HHH", 0, 1, len(images)))
for size, data in images:
    entries.extend(struct.pack("<BBBBHHII", size % 256, size % 256, 0, 0, 1, 32, len(data), offset))
    offset += len(data)
(HERE / "Saidatela.ico").write_bytes(entries + b"".join(data for _, data in images))
