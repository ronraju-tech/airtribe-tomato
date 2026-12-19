# Brand files for mobile builds

One JSON file per brand. `BRAND=<file name> npx expo start` (or an EAS build with `BRAND` set) builds the app for that brand.

| Field | Meaning |
| --- | --- |
| slug | Expo slug and URL scheme |
| name | App name on the home screen |
| brandId | Sent as `X-Brand-Id` on every store request |
| outletId | The outlet whose menu the app shows |
| apiUrl | API origin |
| bundleId, androidPackage | Store identifiers; must be unique per brand |
| primaryColor | Buttons and header |

`demo.json` has placeholder ids. Copy it and fill in a real brand's ids from the admin app.
