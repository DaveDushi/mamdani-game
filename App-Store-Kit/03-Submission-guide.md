# Submit Mamdani Run 2.4.1 (13)

Open **Apps → Mamdani Run → Distribution** in your browser. Use the existing iOS app record, Apple ID 6837266174. Its bundle ID is `com.mamdanirun.game`. [Open the app](https://appstoreconnect.apple.com/apps/6837266174/distribution)

## Version page

1. Select the iOS version marked **Prepare for Submission**. Set its version to **2.4.1**. Use the field values in **01-Store-listing.txt**. Under **Build**, select **+ → 2.4.1 (13)** after Apple finishes processing it. If a compliance question appears, open its **Manage** link.
2. Under **App Previews and Screenshots**, select **iPhone**. On Slate’s Mac Desktop, open **Mamdani Run 2.4.1 Build 13 - App Store Screenshots**. Upload all three numbered PNGs from **iPhone 17 - 1206x2622** in order. In **View All Sizes in Media Manager**, use the corresponding medium Dynamic Island slot. For the large Dynamic Island or 6.9-inch slot use **iPhone 18 Pro Max - 1320x2868**. Both sets show Day Run, Outfits and Race Schedule from the native Release simulator build. The app targets iPhone only. An app preview video is optional. [Apple screenshot sizes](https://developer.apple.com/help/app-store-connect/reference/app-information/screenshot-specifications/)
3. Under **App Review Information → Contact Information**, enter your first name, last name, phone with country code, and monitored email. Under **Sign-in Information**, clear **Sign-in required**. Paste the four paragraphs from **02-App-Review-notes.txt** into **Notes**. An attachment is optional unless Apple requests one.
4. Under **App Store Version Release**, select **Automatically release this version** for a public launch after approval. Save.

## App Information

**If you are uploading from Windows**, the two iPhone folders in this kit contain an alternative set of captures from the actual bundled game rendered at the listed phone sizes. They show the street, pursuit or family sprint, tunnel, and wardrobe. They were rendered on Windows. For the closest match to what reviewers see, use the native iOS Simulator sets on Slate’s Mac when available. Upload one set per display size in numerical order.

Enter the name, subtitle and categories from the listing file. Under **Content Rights**, the game includes third-party material. The avatar meshes carry Microsoft Rocketbox and Avatar Studio MIT notices, and the fonts carry SIL Open Font License notices. Confirm that you have the necessary rights to all third-party material you distribute, including imagery, music, and any names or likenesses requiring authorization. The model and font licenses document only those assets. Apple reviews political satire and depictions of identifiable people under its content and intellectual-property rules. The shop’s fictional sponsorship is disclosed in the reviewer notes. [App Review Guidelines](https://developer.apple.com/app-store/review/guidelines/)

### Age Ratings

Choose **Set Up Age Ratings**. Apple calculates the rating from your answers. The following are proposed answers for the iPhone build. Use the frequency players actually encounter in the game if a prompt differs.

| Question | Suggested answer and basis |
| --- | --- |
| Parental controls, age assurance | No for both. |
| Unrestricted web access, messaging/chat, social media, shared location | No. The external links have fixed destinations. |
| User-generated content | Yes. Players can publish a nickname of up to 15 characters on the season leaderboard. Guideline 1.2 asks for filtering, reporting, blocking and published contact information. The repository currently has no nickname filter, report button or block. |
| Advertising | No. The shop sponsorship is fictional. |
| Contests | Yes if asked as a switch, or Frequent if asked for frequency. Players compete for positions on an ongoing season leaderboard. |
| Simulated gambling, gambling, loot boxes | None or No. Players collect stamps through gameplay. |
| Alcohol, tobacco or drug use or references | Present. Start with Infrequent for the occasional bottle that temporarily reverses the controls. |
| Cartoon or fantasy violence | Present. Cartoon traffic collisions, a recurring chase and bus impacts are part of the main loop. Frequent is a conservative fit. |
| Realistic violence, prolonged graphic or sadistic violence, guns or other weapons | None based on the street and race mechanics reviewed. Confirm the embedded artwork matches. |
| Mature or suggestive themes | Frequent for the recurring political strife and protest satire. Apple includes political strife in this descriptor. |
| Profanity or crude humor | Review the posters, headlines and spoken lines for insult-based humor. Use Infrequent if the occasional barbs fit Apple’s definition. |
| Horror/fear, sexual content or nudity, graphic sexual content, medical/treatment information, health/wellness, dating and relationships | None or No based on the game reviewed. |
| Made for Kids | Leave off. Use the calculated rating unless your own policy requires a higher minimum. |

[Apple’s age-rating definitions](https://developer.apple.com/help/app-store-connect/reference/app-information/age-ratings-values-and-definitions/)

## App Privacy

Enter the privacy URL from the listing. In the data questionnaire, choose **Yes, we collect data**. Optional online play sends a random per-installation player key, distance, run mode and qualifying race attempt information. The server associates scores and claims with the hashed key. Scores appear on the board with the player's optional nickname, or as “iPhone runner”.

| Data type to review | Purpose | Linked | Tracking |
| --- | --- | --- | --- |
| Identifiers → User ID (assigned online player key and optional public nickname) | App Functionality | Yes | No |
| Usage Data → Product Interaction (run mode, distance and race activity) | App Functionality | Yes | No |
| User Content → Gameplay Content (server-stored best scores and final-race qualification) | App Functionality | Yes | No |

The key is generated by the app. It is not an advertising ID or hardware identifier. Native analytics are disabled. Website analytics and web-only player profiles are described separately in the policy. Before publishing the privacy answers, verify which request fields your hosting provider actually retains and how they are used. Cloudflare invocation logging is enabled in the repository. If you retain IP addresses or other identifiers, apply Apple’s definitions to that use and include any additional applicable data types. After saving, use the **Publish** button in **App Privacy** if shown. [Game privacy policy](https://api.mamdanirun.com/privacy) · [Apple’s data definitions](https://developer.apple.com/app-store/app-privacy-details/)

## Pricing, availability and compliance

- **Pricing and Availability.** Choose **Free** and **Public** for the requested launch. Start with the United States only. Before adding another country, have a lawyer check its rules on parody, likeness and defamation. Some storefronts require additional filings for games, including mainland China and Vietnam. Supply genuine approvals for those regions or leave those regions unselected. If prompted for a tax category, use the app/software category applicable to your account. [Apple’s regional requirements](https://developer.apple.com/help/app-store-connect/reference/app-information/app-and-compliance-information/)
- **Export compliance.** If asked which encryption algorithms the app implements itself, the reviewed iOS code relies on Apple-provided networking and system randomness. For a build using only OS-provided encryption, select **None of the algorithms mentioned above** on the algorithms screen. If the wording asks whether the app uses encryption at all, include HTTPS and follow the OS-only path. Apple says OS-only encryption requires no uploaded documentation. [Apple’s encryption table](https://developer.apple.com/help/app-store-connect/reference/app-information/export-compliance-documentation-for-encryption/)
- **Business and agreements.** Check for outstanding agreements in **Business**. For EU availability, the account holder must determine and complete the **Digital Services Act** trader declaration and verification. The public trader contact details and the private App Review contact serve different purposes. [Apple’s trader guidance](https://developer.apple.com/help/app-store-connect/manage-compliance-information/manage-european-union-digital-services-act-trader-requirements/)
- **Payments and support.** The optional U.S. storefront link leads to Buy Me a Coffee. Check the destination is still a voluntary tip with no in-game perks or purchases, as described in the notes. Also open the public Support URL and check that its GitHub Issues contact link accepts reports. [Apple’s App Review Guidelines](https://developer.apple.com/app-store/review/guidelines/)
- **Accessibility, Game Center, purchases and optional assets.** The game uses its own rankings. Keep Game Center, in-app purchases, subscriptions and custom license fields empty unless you actually configure them. For accessibility labels, claim only features tested against Apple’s criteria for the entire game.

## Before sending

1. On your iPhone, open the TestFlight copy. Start a run offline, swipe and tap, open the Shop, background and resume the game. On a connection, enable online play, finish a run, check Rankings, and use **City Wire → Online play and data → Delete online data** on a test save. This exercises the same paths described to App Review.
2. Reopen **2.4.1** and check that the build, screenshots, listing, copyright and private review contact all appear. The public marketing page, support page, privacy policy and native rankings endpoint returned HTTP 200 during preparation. The project passed all 95 automated tests.
3. Select **Add for Review**, open **Draft Submissions**, and click **Submit for Review**. **Waiting for Review** confirms Apple received the submission. Apple makes the approval decision. [Apple’s submission steps](https://developer.apple.com/help/app-store-connect/manage-submissions-to-app-review/submit-an-app/)
