"""Romanian for the messages the API sends (errors, confirmations, short feedback).

Views keep returning English; ``core.renderers`` swaps the text on the way out when the
app asks for Romanian. Keyed by the English string, so an edited or missing entry falls
back to English. ``tests/test_romanian_api_text.py`` checks the keys still exist in the code.
"""

from __future__ import annotations

import re


def ro_count(n: int, one: str, few: str, many: str) -> str:
    """``1 rând``, ``3 rânduri``, ``20 de rânduri``."""
    n = int(n)
    if n == 1:
        return f"{n} {one}"
    if n == 0 or 1 <= n % 100 <= 19:
        return f"{n} {few}"
    return f"{n} {many}"


MESSAGES = {
    # --- Django / DRF / SimpleJWT -------------------------------------------------
    "Authentication credentials were not provided.": "Trebuie să te conectezi.",
    "Incorrect authentication credentials.": "Date de conectare greșite.",
    "Given token not valid for any token type": "Sesiunea a expirat. Conectează-te din nou.",
    "Token is invalid or expired": "Sesiunea a expirat. Conectează-te din nou.",
    "Token is invalid": "Sesiunea a expirat. Conectează-te din nou.",
    "Token is expired": "Sesiunea a expirat. Conectează-te din nou.",
    "User not found": "Utilizatorul nu a fost găsit.",
    "User is inactive": "Contul este inactiv.",
    "You do not have permission to perform this action.": "Nu ai permisiunea să faci asta.",
    "Not found.": "Nu am găsit ce căutai.",
    "Update the app to see the economic calendar.": "Actualizează aplicația ca să vezi calendarul economic.",
    "A server error occurred.": "A apărut o eroare pe server.",
    "Invalid input.": "Date invalide.",
    "This field is required.": "Câmpul este obligatoriu.",
    "This field may not be blank.": "Câmpul nu poate fi gol.",
    "This field may not be null.": "Câmpul nu poate fi gol.",
    "Enter a valid email address.": "Introdu o adresă de email validă.",
    "A valid number is required.": "Introdu un număr valid.",
    "A valid integer is required.": "Introdu un număr întreg.",
    "Not a valid string.": "Text invalid.",
    "Must be a valid boolean.": "Valoare invalidă.",
    "This password is too common.": "Parola este prea comună.",
    "This password is entirely numeric.": "Parola nu poate conține doar cifre.",
    "A user with that username already exists.": "Numele de utilizator este deja folosit.",
    # --- Plans and limits ---------------------------------------------------------
    "This feature is available on Premium plans only.": (
        "Funcția este disponibilă doar cu un plan plătit."
    ),
    "You have reached today's limit for this feature.": (
        "Ai atins limita de azi pentru această funcție."
    ),
    "Requires Plus or Pro plan.": "Ai nevoie de planul Plus sau Pro.",
    "Explain limit reached.": "Ai atins limita de explicații.",
    "Coach brief requires Plus or Pro.": "Rezumatul coach-ului cere planul Plus sau Pro.",
    "Scan requires Pro.": "Scanarea cere planul Pro.",
    "Voice tutor requires Pro.": "Tutorul vocal cere planul Pro.",
    "Upgrade required to access this learning path.": (
        "Ai nevoie de un plan superior pentru acest traseu."
    ),
    # --- Account ------------------------------------------------------------------
    "You must accept the Terms of Service and Privacy Policy.": (
        "Trebuie să accepți Termenii și Politica de confidențialitate."
    ),
    "Email is required.": "Adresa de email este obligatorie.",
    "Unable to create account with the provided details. If you already have an account, try "
    "signing in or resetting your password.": (
        "Nu am putut crea contul cu aceste date. Dacă ai deja un cont, conectează-te sau "
        "resetează-ți parola."
    ),
    "Invalid referral code.": "Cod de recomandare invalid.",
    "Referral code is required.": "Introdu codul de recomandare.",
    "Referral code is valid.": "Codul de recomandare este valid.",
    "Referral applied successfully": "Codul de recomandare a fost aplicat.",
    "You cannot refer yourself.": "Nu îți poți folosi propriul cod.",
    "Apple sign-in is not configured.": "Conectarea cu Apple nu este disponibilă acum.",
    "Invalid or expired Apple credential.": "Conectarea cu Apple a expirat. Încearcă din nou.",
    "This email is already linked to a different Apple ID.": (
        "Adresa de email este deja legată de alt Apple ID."
    ),
    "Sign in failed. Please try again.": "Conectarea a eșuat. Încearcă din nou.",
    "Google sign-in is not configured.": "Conectarea cu Google nu este disponibilă acum.",
    "Invalid or expired Google credential.": "Conectarea cu Google a expirat. Încearcă din nou.",
    "Invalid credential audience.": "Conectarea cu Google a eșuat. Încearcă din nou.",
    "Missing credential.": "Conectarea a eșuat. Încearcă din nou.",
    "Google account has no email we can use.": (
        "Contul Google nu are o adresă de email pe care să o putem folosi."
    ),
    "Your Google email is not verified.": "Adresa ta de email Google nu este verificată.",
    "Security verification is required. Please refresh the page and try again, or sign in with "
    "Google.": (
        "Este nevoie de verificarea de securitate. Reîncarcă pagina și încearcă din nou sau "
        "conectează-te cu Google."
    ),
    "Security verification failed. Please try again.": (
        "Verificarea de securitate a eșuat. Încearcă din nou."
    ),
    "Logout successful.": "Te-ai deconectat.",
    "Username and password are required.": "Introdu numele de utilizator și parola.",
    "Invalid username or password.": "Nume de utilizator sau parolă greșită.",
    "An error occurred during login.": "A apărut o eroare la conectare.",
    "Invalid registration data.": "Datele de înregistrare nu sunt valide.",
    "Account could not be created. Please try again or use Sign in with Google.": (
        "Contul nu a putut fi creat. Încearcă din nou sau conectează-te cu Google."
    ),
    "Refresh token is invalid or expired.": "Sesiunea a expirat. Conectează-te din nou.",
    "No refresh token provided.": "Sesiunea a expirat. Conectează-te din nou.",
    "An error occurred during token refresh.": "Sesiunea nu a putut fi reînnoită.",
    "Token refresh failed.": "Sesiunea nu a putut fi reînnoită.",
    "Current password is incorrect.": "Parola actuală este greșită.",
    "This account has no password yet. Use Forgot password on the sign-in screen to add one.": (
        "Contul acesta nu are încă parolă. Ca să adaugi una, apasă „Ai uitat parola?” "
        "pe ecranul de conectare."
    ),
    "New passwords do not match.": "Parolele noi nu se potrivesc.",
    "Passwords do not match.": "Parolele nu se potrivesc.",
    "Password changed successfully.": "Parola a fost schimbată.",
    "Password reset link sent.": "Ți-am trimis linkul de resetare a parolei.",
    "Password reset successful.": "Parola a fost resetată.",
    "Token is valid, proceed with password reset.": "Link valid. Alege o parolă nouă.",
    "Invalid user ID or token.": "Linkul nu este valid sau a expirat.",
    "Invalid or expired token.": "Linkul nu este valid sau a expirat.",
    "Invalid token.": "Linkul nu este valid sau a expirat.",
    "Account deleted successfully.": "Contul a fost șters.",
    "Account could not be deleted. Please try again.": (
        "Contul nu a putut fi șters. Încearcă din nou."
    ),
    "Profile updated successfully.": "Profilul a fost actualizat.",
    "Settings updated successfully.": "Setările au fost actualizate.",
    "Profile not found.": "Profilul nu a fost găsit.",
    "Profile not found": "Profilul nu a fost găsit.",
    "Invalid avatar URL. Only DiceBear and Cloudinary avatars are allowed.": (
        "Acest avatar nu poate fi folosit."
    ),
    # --- Friends, duels, leaderboards ---------------------------------------------
    "You cannot send a request to yourself": "Nu îți poți trimite ție o cerere.",
    "Friend request already sent": "Ai trimis deja o cerere de prietenie.",
    "Friend request sent successfully": "Cererea de prietenie a fost trimisă.",
    "Friend request accepted.": "Cererea de prietenie a fost acceptată.",
    "Friend request rejected.": "Cererea de prietenie a fost respinsă.",
    "Friend request not found.": "Cererea de prietenie nu a fost găsită.",
    "User not found.": "Utilizatorul nu a fost găsit.",
    "Invalid action": "Acțiune invalidă.",
    "Invalid action.": "Acțiune invalidă.",
    "Opponent not found": "Adversarul nu a fost găsit.",
    "Duel is still in progress.": "Duelul este încă în desfășurare.",
    # --- Lessons, exercises, quizzes ----------------------------------------------
    "Course not found.": "Cursul nu a fost găsit.",
    "Lesson not found.": "Lecția nu a fost găsită.",
    "Lesson not found": "Lecția nu a fost găsită.",
    "Lesson completed!": "Lecție terminată!",
    "Section not found": "Secțiunea nu a fost găsită.",
    "Section not found.": "Secțiunea nu a fost găsită.",
    "Section not available.": "Secțiunea nu este disponibilă.",
    "Section completed!": "Secțiune terminată!",
    "Quiz not found.": "Quiz-ul nu a fost găsit.",
    "Exercise not found.": "Exercițiul nu a fost găsit.",
    "No exercises available": "Nu există exerciții disponibile.",
    "User answer is required": "Alege sau scrie un răspuns.",
    "Please wait before submitting again": "Așteaptă puțin înainte să trimiți din nou.",
    "On point - keep going!": "Exact! Continuă tot așa!",
    "Not quite. Re-read the prompt and try again.": (
        "Nu chiar. Recitește cerința și încearcă din nou."
    ),
    "Re-read the question carefully and check your formula.": (
        "Recitește cu atenție întrebarea și verifică formula."
    ),
    "Think about which concept this exercise is testing.": (
        "Gândește-te ce noțiune verifică exercițiul."
    ),
    "Take another look at the prompt — one detail is key.": (
        "Mai uită-te o dată la cerință: un detaliu e esențial."
    ),
    "Progress reset successfully.": "Progresul a fost resetat.",
    "No progress found to reset.": "Nu există progres de resetat.",
    "No stored progress for this section.": "Nu există progres salvat pentru secțiune.",
    "Please complete onboarding to unlock your personalized path.": (
        "Răspunde la întrebările de început ca să-ți deblochezi traseul personalizat."
    ),
    "Recommended courses based on your goals, progress, and mastery.": (
        "Cursuri recomandate după obiectivele, progresul și nivelul tău."
    ),
    "Your first tile is unlocked. Upgrade to continue the climb.": (
        "Primul curs e deblocat. Treci la Plus sau Pro ca să mergi mai departe."
    ),
    "Recommended to reinforce one of your weakest skills.": (
        "Recomandat ca să întărești una dintre abilitățile tale mai slabe."
    ),
    "Recommended to build a balanced money foundation.": (
        "Recomandat ca să-ți construiești o bază financiară solidă."
    ),
    "Complete the first section to unlock momentum.": "Termină prima secțiune ca să prinzi avânt.",
    "Watch or read one concept, then answer one exercise.": (
        "Citește sau urmărește o noțiune, apoi rezolvă un exercițiu."
    ),
    "Finish one lesson to mark this course as in progress.": (
        "Termină o lecție ca să marchezi cursul ca început."
    ),
    "Finish your first climb free — unlock the full personalized path with Plus or Pro.": (
        "Prima etapă e gratuită. Deblochează tot traseul personalizat cu Plus sau Pro."
    ),
    "We're having trouble generating recommendations. Our team has been notified.": (
        "Nu putem genera recomandări acum. Echipa noastră a fost anunțată."
    ),
    "Unable to refresh recommendations right now.": ("Recomandările nu pot fi actualizate acum."),
    "Could not generate explanation.": "Explicația nu a putut fi generată.",
    "Could not generate brief.": "Rezumatul nu a putut fi generat.",
    "Unexpected error.": "A apărut o eroare neașteptată.",
    # --- Onboarding ---------------------------------------------------------------
    "No questionnaire progress found. Please start the questionnaire.": (
        "Nu ai început chestionarul."
    ),
    "No questionnaire progress found": "Nu ai început chestionarul.",
    "Questionnaire already completed": "Ai completat deja chestionarul.",
    "Questionnaire completed successfully": "Chestionar completat.",
    "No more questions available": "Nu mai sunt întrebări.",
    "Cannot abandon a completed questionnaire": "Chestionarul este deja completat.",
    # --- Missions, hearts, streaks, rewards ---------------------------------------
    "Mission already completed.": "Ai terminat deja misiunea.",
    "Mission completed successfully.": "Misiune finalizată.",
    "Mission progress updated.": "Progresul misiunii a fost actualizat.",
    "Mission swapped successfully.": "Misiunea a fost schimbată.",
    "Mission not found for this user.": "Misiunea nu a fost găsită.",
    "Mission not found.": "Misiunea nu a fost găsită.",
    "You can only swap one mission per day.": "Poți schimba o singură misiune pe zi.",
    "Cannot swap a completed mission.": "Nu poți schimba o misiune terminată.",
    "No suitable replacement mission available.": "Nu există acum o misiune potrivită de schimb.",
    "An error occurred while fetching missions.": "Misiunile nu au putut fi încărcate.",
    "An error occurred while updating mission progress.": (
        "Progresul misiunii nu a putut fi actualizat."
    ),
    "An error occurred while completing mission.": "Misiunea nu a putut fi finalizată.",
    "An error occurred while swapping mission.": "Misiunea nu a putut fi schimbată.",
    "An error occurred.": "A apărut o eroare.",
    "Hearts can only be granted when you are out of hearts": (
        "Poți primi inimi doar când nu mai ai niciuna."
    ),
    "You've used all your free heart refills for today. Upgrade to Plus for faster, unlimited "
    "refills.": (
        "Ai folosit toate reîncărcările gratuite de inimi de azi. Cu Plus ai reîncărcări mai "
        "rapide și nelimitate."
    ),
    "No streak_freeze items available.": "Nu ai niciun îngheț de serie.",
    "No streak_boost items available.": "Nu ai niciun bonus de serie.",
    "streak_freeze used successfully.": "Ai folosit un îngheț de serie.",
    "streak_boost used successfully.": "Ai folosit un bonus de serie.",
    "Streak freeze applied.": "Ai folosit un îngheț de serie.",
    "No streak gap to repair.": "Seria ta nu are nimic de reparat.",
    "Insufficient funds": "Nu ai destule monede.",
    "Transaction successful!": "Tranzacție reușită!",
    "Reward not found or inactive": "Recompensa nu este disponibilă.",
    "Server error processing transaction": "Tranzacția nu a putut fi procesată.",
    "You already completed today's finance fact.": "Ai citit deja informația de azi.",
    "Fact marked as read!": "Marcat ca citit!",
    "Failed to get finance fact": "Informația zilei nu a putut fi încărcată.",
    "Failed to mark fact": "Nu am putut salva că ai citit informația.",
    # --- Savings, portfolio, markets ----------------------------------------------
    "Amount must be positive": "Suma trebuie să fie mai mare ca zero.",
    "Amount must be greater than 0": "Suma trebuie să fie mai mare ca zero.",
    "Savings updated!": "Economiile au fost actualizate!",
    "Invalid numeric value": "Introdu un număr valid.",
    "Invalid amount.": "Sumă invalidă.",
    "Failed to retrieve savings balance": "Soldul economiilor nu a putut fi încărcat.",
    "Server error processing savings": "Economiile nu au putut fi salvate.",
    "Asset type is required.": "Alege tipul activului.",
    "Symbol is required.": "Introdu simbolul.",
    "Stock symbol is required.": "Introdu simbolul acțiunii.",
    "Stock symbol is too long.": "Simbolul acțiunii este prea lung.",
    "Symbol too long.": "Simbolul este prea lung.",
    "Quantity is required.": "Introdu cantitatea.",
    "Quantity must be a positive number.": "Cantitatea trebuie să fie un număr pozitiv.",
    "Quantity must be greater than zero.": "Cantitatea trebuie să fie mai mare ca zero.",
    "Purchase price is required.": "Introdu prețul de cumpărare.",
    "Purchase price must be a number.": "Prețul de cumpărare trebuie să fie un număr.",
    "Purchase price must be greater than zero.": (
        "Prețul de cumpărare trebuie să fie mai mare ca zero."
    ),
    "Purchase date is required.": "Alege data cumpărării.",
    "Purchase date cannot be in the future.": "Data cumpărării nu poate fi în viitor.",
    "Price feed unavailable.": "Prețurile nu sunt disponibile acum.",
    "Unable to fetch price data.": "Prețul nu a putut fi încărcat.",
    "No price data available.": "Nu există date despre preț.",
    "Unable to fetch forex rate.": "Cursul valutar nu a putut fi încărcat.",
    "Unable to fetch crypto price.": "Prețul criptomonedei nu a putut fi încărcat.",
    "Crypto not found.": "Criptomoneda nu a fost găsită.",
    "Could not fetch current price for symbol.": "Prețul actual nu a putut fi încărcat.",
    "Insufficient virtual cash.": "Nu ai destui bani virtuali.",
    "Market data is temporarily unavailable.": "Datele de piață nu sunt disponibile acum.",
    "monthly_target must be non-negative": "Suma lunară nu poate fi negativă.",
    # --- Payments -----------------------------------------------------------------
    "No active subscription found in RevenueCat.": "Nu am găsit un abonament activ.",
    "No active subscription.": "Nu ai un abonament activ.",
    "This checkout session does not belong to your account": "Plata nu aparține contului tău.",
    "Payment verification failed": "Plata nu a putut fi verificată.",
    "Payment processing failed. Please try again.": (
        "Plata nu a putut fi procesată. Încearcă din nou."
    ),
    "Payment is not configured. Please try again later.": (
        "Plățile nu sunt disponibile acum. Încearcă mai târziu."
    ),
    "Starter plan does not require checkout. Use the free option on the plans page.": (
        "Planul Starter este gratuit și nu are nevoie de plată."
    ),
    "This plan is not configured for checkout. Please try another plan or contact support.": (
        "Planul nu poate fi cumpărat acum. Alege alt plan sau scrie-ne."
    ),
    "This plan is not configured for billing. Contact support.": (
        "Planul nu poate fi cumpărat acum. Scrie-ne."
    ),
    "To use Starter, cancel your paid subscription at period end or use the customer portal.": (
        "Ca să treci la Starter, anulează abonamentul la finalul perioadei sau din portalul de "
        "abonamente."
    ),
    "No active subscription found. Refresh the page to sync, or subscribe from the plans page.": (
        "Nu am găsit un abonament activ. Reîncarcă pagina sau alege un plan."
    ),
    "No active subscription found. If you have a subscription, refresh the page to sync, or "
    "contact support.": (
        "Nu am găsit un abonament activ. Dacă ai unul, reîncarcă pagina sau scrie-ne."
    ),
    "We couldn't verify an active subscription from Stripe/RevenueCat. If you subscribed "
    "recently, try again in a moment.": (
        "Nu am putut confirma un abonament activ. Dacă te-ai abonat recent, încearcă din nou "
        "peste câteva momente."
    ),
    "Your subscription can't be changed right now. Use Manage subscription (portal) instead.": (
        "Abonamentul nu poate fi schimbat acum. Folosește Gestionează abonamentul."
    ),
    "Could not change plan. Try Manage subscription or contact support.": (
        "Planul nu a putut fi schimbat. Folosește Gestionează abonamentul sau scrie-ne."
    ),
    "Could not open customer portal. Please try again or contact support.": (
        "Portalul de abonamente nu a putut fi deschis. Încearcă din nou sau scrie-ne."
    ),
    "Failed to cancel subscription. Please try again.": (
        "Abonamentul nu a putut fi anulat. Încearcă din nou."
    ),
    "Server error. Please try again later.": "Eroare pe server. Încearcă mai târziu.",
    "Server error": "Eroare pe server.",
    "Unable to verify entitlements right now.": "Nu putem verifica planul tău acum.",
    # --- Budget, Personal CFO, statements -----------------------------------------
    "Could not build dashboard. Please try again.": (
        "Panoul nu a putut fi încărcat. Încearcă din nou."
    ),
    "Could not resolve narrative.": "Rezumatul nu a putut fi încărcat.",
    "Coach unavailable.": "Coach-ul nu este disponibil acum.",
    "Free statement saves used up.": "Ai folosit toate salvările gratuite de extrase.",
    "You've used your AI insights for today.": "Ai folosit toate analizele AI de azi.",
    "Attach a CSV statement export, or paste its contents.": (
        "Atașează un extras CSV sau lipește conținutul lui."
    ),
    "Upload a statement your bank exported: CSV, PDF, Excel, OFX/QFX or QIF.": (
        "Încarcă un extras exportat de banca ta: CSV, PDF, Excel, OFX/QFX sau QIF."
    ),
    "Couldn't read that file.": "Fișierul nu a putut fi citit.",
    "This import has no transactions left.": "Importul nu mai are tranzacții.",
    "That's an old .xls file. Re-save it as .xlsx or CSV and try again.": (
        "Este un fișier .xls vechi. Salvează-l ca .xlsx sau CSV și încearcă din nou."
    ),
    "Could not read that file as text.": "Fișierul nu a putut fi citit.",
    "Couldn't find a header row. Make sure the CSV includes column names.": (
        "Nu am găsit capul de tabel. Verifică dacă fișierul CSV are numele coloanelor."
    ),
    "No transactions could be read from that file. Check it's a statement export.": (
        "Nu am putut citi nicio tranzacție. Verifică dacă fișierul este un extras de cont."
    ),
    "That file is empty.": "Fișierul este gol.",
    "That file has no rows.": "Fișierul nu are niciun rând.",
    "That spreadsheet has no rows.": "Tabelul nu are niciun rând.",
    "Spreadsheet statements aren't supported on this server yet.": (
        "Extrasele Excel nu sunt acceptate încă."
    ),
    "That spreadsheet couldn't be opened. Try exporting as CSV instead.": (
        "Tabelul nu a putut fi deschis. Încearcă un export CSV."
    ),
    "Couldn't find a date column.": "Nu am găsit o coloană cu data.",
    "Couldn't find an amount column.": "Nu am găsit o coloană cu suma.",
    "PDF statements aren't supported on this server yet.": (
        "Extrasele PDF nu sunt acceptate încă."
    ),
    "That PDF is password protected. Remove the password and try again.": (
        "PDF-ul este protejat cu parolă. Elimină parola și încearcă din nou."
    ),
    "That PDF couldn't be read. If your bank also offers CSV, use that instead.": (
        "PDF-ul nu a putut fi citit. Dacă banca ta oferă și CSV, folosește-l pe acela."
    ),
    "That PDF has no selectable text — it looks like a scan. Download the statement again from "
    "your bank, or use a CSV export.": (
        "PDF-ul nu conține text, pare o scanare. Descarcă din nou extrasul de la bancă sau "
        "folosește un export CSV."
    ),
    "All amounts were positive, so they were read as money out. Check the totals below before "
    "saving.": (
        "Toate sumele erau pozitive, așa că le-am citit ca plăți. Verifică totalurile de mai "
        "jos înainte să salvezi."
    ),
    "PDF statements are read from the printed layout, so they are less exact than a CSV export. "
    "If your bank also offers CSV or OFX, prefer that.": (
        "Extrasele PDF sunt citite după aspectul paginii, deci sunt mai puțin exacte decât un "
        "CSV. Dacă banca ta oferă CSV sau OFX, alege-l pe acela."
    ),
    # --- AI tutor, voice, scan ----------------------------------------------------
    "Prompt is too long.": "Mesajul este prea lung.",
    "Prompt is required.": "Scrie un mesaj.",
    "Request already in progress.": "Cererea este deja în lucru.",
    "AI tutor unavailable.": "Tutorul AI nu este disponibil acum.",
    "Daily AI usage limit reached. Resets at midnight UTC.": (
        "Ai atins limita zilnică pentru AI. Se resetează la miezul nopții (UTC)."
    ),
    "Unexpected server error.": "A apărut o eroare neașteptată pe server.",
    "Hi! I'm your Garzoni finance tutor. What would you like to learn today?": (
        "Salut! Sunt tutorul tău financiar Garzoni. Ce ai vrea să înveți azi?"
    ),
    "Conversation reset. What financial topic shall we tackle?": (
        "Conversația a fost resetată. Despre ce subiect financiar vorbim?"
    ),
    "image file required.": "Alege o imagine.",
    "Image too large (max 20 MB).": "Imaginea este prea mare (maximum 20 MB).",
    "File must be an image.": "Fișierul trebuie să fie o imagine.",
    "Could not parse scan result.": "Bonul nu a putut fi citit. Încearcă altă poză.",
    "Scan unavailable.": "Scanarea nu este disponibilă acum.",
    "audio file required.": "Lipsește înregistrarea audio.",
    "Audio file too large (max 25 MB).": "Înregistrarea este prea mare (maximum 25 MB).",
    "Could not transcribe audio.": "Nu am înțeles înregistrarea. Încearcă din nou.",
    "Voice tutor unavailable.": "Tutorul vocal nu este disponibil acum.",
    # --- Support ------------------------------------------------------------------
    "Email and message are required.": "Completează emailul și mesajul.",
    "Your message has been received!": "Am primit mesajul tău!",
    "We couldn't queue your message right now. Please try again.": (
        "Mesajul nu a putut fi trimis acum. Încearcă din nou."
    ),
    "Thanks for your feedback!": "Mulțumim pentru părere!",
    "You have already voted this way": "Ai votat deja așa.",
    "Support entry not found": "Articolul nu a fost găsit.",
}


def _seconds(match) -> str:
    seconds = int(match["n"])
    if seconds >= 3600:
        wait = ro_count(-(-seconds // 3600), "oră", "ore", "de ore")
    elif seconds >= 60:
        wait = ro_count(-(-seconds // 60), "minut", "minute", "de minute")
    else:
        wait = ro_count(seconds, "secundă", "secunde", "de secunde")
    return f"Prea multe încercări. Încearcă din nou peste {wait}."


# Messages with a value inside. Matched against the whole string.
PATTERNS = [
    (r"Request was throttled\. Expected available in (?P<n>\d+) seconds?\.", _seconds),
    (r"Request was throttled\.", lambda m: "Prea multe încercări. Încearcă din nou mai târziu."),
    (
        r"This password is too short\. It must contain at least (?P<n>\d+) characters?\.",
        lambda m: "Parola este prea scurtă. Trebuie să aibă cel puțin "
        + ro_count(m["n"], "caracter", "caractere", "de caractere")
        + ".",
    ),
    (
        r"The password is too similar to the .+\.",
        lambda m: "Parola seamănă prea mult cu datele contului tău.",
    ),
    (
        r"You must confirm you are at least (?P<n>\d+) years old\.",
        lambda m: "Trebuie să confirmi că ai cel puțin "
        + ro_count(m["n"], "an", "ani", "de ani")
        + ".",
    ),
    (r"Asset type must be one of: (?P<v>.+)\.", lambda m: f"Tipul activului poate fi: {m['v']}."),
    (r"Invalid symbol: (?P<v>.*)", lambda m: f"Simbol invalid: {m['v']}"),
    (
        r"No market data found for (?P<v>.+)\.",
        lambda m: f"Nu am găsit date de piață pentru {m['v']}.",
    ),
    (
        r"That statement is larger than the (?P<n>\d+)KB limit for your plan\.",
        lambda m: f"Extrasul depășește limita de {m['n']} KB a planului tău.",
    ),
    (
        r"That PDF has more than (?P<n>\d+) pages\. Export a shorter date range\.",
        lambda m: "PDF-ul are mai mult de "
        + ro_count(m["n"], "pagină", "pagini", "de pagini")
        + ". Exportă o perioadă mai scurtă.",
    ),
    (
        r"Only the first (?P<n>\d+) transactions were read\.",
        lambda m: "Am citit doar primele "
        + ro_count(m["n"], "tranzacție", "tranzacții", "de tranzacții")
        + ".",
    ),
    (
        r"(?P<n>\d+) row\(s\) were skipped because they had no usable date or amount\.",
        lambda m: "Fără dată sau sumă utilizabilă, deci ignorate: "
        + ro_count(m["n"], "rând", "rânduri", "de rânduri")
        + ".",
    ),
    (
        r"This statement mixes (?P<n>\d+) currencies; totals are shown in (?P<v>\w+)\.",
        lambda m: "Extrasul are "
        + ro_count(m["n"], "monedă", "monede", "de monede")
        + f"; totalurile sunt în {m['v']}.",
    ),
    (
        r"(?P<n>\d+) line\(s\) had no money-in column or balance to check against and were read "
        r"as money out\. Check the sample below\.",
        lambda m: "Fără coloană de încasări sau sold, deci citite ca plăți: "
        + ro_count(m["n"], "rând", "rânduri", "de rânduri")
        + ". Verifică exemplul de mai jos.",
    ),
]
_PATTERNS = [(re.compile(pattern), render) for pattern, render in PATTERNS]
_SENTENCE = re.compile(r"(?<=\.) (?=[A-Z])")


def _translate_one(text: str) -> str | None:
    if text in MESSAGES:
        return MESSAGES[text]
    for pattern, render in _PATTERNS:
        match = pattern.fullmatch(text)
        if match:
            return render(match)
    return None


def to_romanian(text: str) -> str:
    """Romanian for a known API message; anything unknown comes back unchanged."""
    whole = _translate_one(text)
    if whole is not None:
        return whole
    # Password rules arrive joined ("This password is too short. … This password is …").
    # Pair up sentences, and only answer in Romanian when every piece is known.
    parts, out = _SENTENCE.split(text), []
    if len(parts) < 2 or len(parts) > 12:
        return text
    i = 0
    while i < len(parts):
        for size in (2, 1):
            piece = _translate_one(" ".join(parts[i : i + size]))
            if piece is not None and i + size <= len(parts):
                out.append(piece)
                i += size
                break
        else:
            return text
    return " ".join(out)
