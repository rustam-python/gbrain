**Google Contacts pages now slug non-ASCII names (Cyrillic, CJK) to their own NFC spelling, and names that slug to nothing (emoji-only, whitespace) keep the stable id path instead of losing their page (#10450).**

### Fixed
- `personSlugFromContact` runs contact names through the fork's NFC-aware `slugifyText` (ADR-0002), so 张三 and Иван get pages under their own spelling instead of upstream's ASCII-only id path.
- A name that slugs to nothing falls back to the stable `contactIdSlug` path whenever the contact has an email or phone, restoring the #10450 id-path fallback on top of the fork's slugger; a contact with neither email nor phone still gets no page.
