# Link Entries Script

A generic Node.js script to populate a reference field on a Contentful entry with links to other entries, resolved either by identifiers from a CSV file or by tag.

## ⚠️ Important Disclaimer

**This is a sample script provided for demonstration purposes only.**

- This script is **NOT covered by any Contentful SLAs**
- Use with **extreme caution** in production environments
- Always test in a development or staging environment first
- Use `DRY_RUN=true` to preview changes before applying them
- Contentful is not responsible for any data loss resulting from the use of this script

## What It Does

This script allows you to:

1. **Find a target entry** by slug or ID
2. **Resolve entries to link** either by:
   - Reading identifiers from a CSV file and matching them against a field
   - Finding entries with a specific tag
3. **Update a reference field** on the target entry with the resolved links
4. **Choose merge or replace mode**:
   - `replace`: Replaces all existing links with the new ones
   - `merge`: Adds new links to existing ones (no duplicates)
5. **Optionally publish** the updated entry

## Use Cases

- Bulk-link sections to a page
- Add related articles to a post
- Associate components with a layout
- Link products to a category
- Any scenario where you need to populate a multi-reference field

## Prerequisites

- **Node.js 18 or higher**
- A Contentful account with appropriate access tokens
- Required npm packages (see Installation)

## Installation

1. Clone or download this repository to your local machine

2. Install dependencies:

```bash
npm install
```

3. Copy the example environment file and configure it:

```bash
cp .env.example .env
```

Then edit `.env` with your Contentful credentials and configuration.

4. (Optional) Copy the example CSV if using identifier mode:

```bash
cp example-identifiers.csv identifiers.csv
```

Then edit `identifiers.csv` with your actual entry identifiers.

## Quick Start

After installation:

1. **Configure your environment**: Edit `.env` with your Contentful tokens and settings
2. **Prepare your CSV** (if using identifier mode): Edit `identifiers.csv` with entry identifiers
3. **Test with dry run**: `DRY_RUN=true node link-entries.js`
4. **Apply changes**: `DRY_RUN=false node link-entries.js`

## Configuration

Your `.env` file (copied from `.env.example`) should contain the following variables:

```env
# Required: Contentful credentials
CONTENTFUL_MANAGEMENT_TOKEN=your_management_token
CONTENTFUL_DELIVERY_TOKEN=your_delivery_token
SPACE_ID=your_space_id
ENVIRONMENT_ID=master
LOCALE=en-US

# Target entry (the entry you want to update)
# Option 1: Find by slug
TARGET_ENTRY_SLUG=my-page-slug
TARGET_CONTENT_TYPE=page
TARGET_SLUG_FIELD=slug

# Option 2: Use entry ID directly
TARGET_ENTRY_ID=abc123xyz

# Reference field to populate
TARGET_FIELD_ID=sections

# Entries to link - Resolution mode
RESOLVE_MODE=identifier  # or 'tag'

# For identifier mode: Match entries by field value from CSV
LINKED_CONTENT_TYPE=section
LINKED_IDENTIFIER_FIELD=slug
CSV_PATH=./identifiers.csv

# For tag mode: Find entries by tag
LINKED_TAG_ID=myTagId

# Optional: Preview API for draft content
USE_PREVIEW=false
CONTENTFUL_PREVIEW_TOKEN=your_preview_token

# Operation mode
MODE=replace       # 'replace' or 'merge'
PUBLISH=true       # Publish after update
DRY_RUN=true       # Preview changes without applying
BATCH_SIZE=100     # Batch size for CSV resolution
```

### Required Variables

#### Core Configuration
- `CONTENTFUL_MANAGEMENT_TOKEN` - Management API token (for updates)
- `CONTENTFUL_DELIVERY_TOKEN` - Delivery API token (for queries)
- `SPACE_ID` - Your Contentful space ID
- `ENVIRONMENT_ID` - Environment to work with (default: `master`)

#### Target Entry
Choose one method to identify the target entry:
- **By slug**: Set `TARGET_ENTRY_SLUG`, `TARGET_CONTENT_TYPE`, and optionally `TARGET_SLUG_FIELD`
- **By ID**: Set `TARGET_ENTRY_ID` directly

#### Reference Field
- `TARGET_FIELD_ID` - The reference field on the target entry to populate

#### Linked Entries
Choose resolution mode:
- **Identifier mode** (`RESOLVE_MODE=identifier`):
  - `LINKED_CONTENT_TYPE` - Content type of entries to link
  - `LINKED_IDENTIFIER_FIELD` - Field to match against CSV values
  - `CSV_PATH` - Path to CSV file with identifiers
  
- **Tag mode** (`RESOLVE_MODE=tag`):
  - `LINKED_CONTENT_TYPE` - Content type of entries to link
  - `LINKED_TAG_ID` - Tag ID to filter by

## CSV Format

For identifier mode, create a CSV file with one of these formats:

### With Header
```csv
identifier
section-hero
section-features
section-cta
```

### Without Header
```csv
section-hero
section-features
section-cta
```

The script automatically detects which format you're using.

## Usage

### 1. Dry Run (Recommended First Step)

Always start with a dry run to preview what will happen:

```bash
DRY_RUN=true node link-entries.js
```

Or set it in your `.env` file:
```env
DRY_RUN=true
```

This will show you:
- Which target entry will be updated
- How many entries will be linked
- No actual changes are made

### 2. Apply Changes

Once you've verified the dry run looks correct:

```bash
DRY_RUN=false node link-entries.js
```

### 3. Examples

#### Example 1: Link sections to a page (replace mode)

```env
TARGET_ENTRY_SLUG=homepage
TARGET_CONTENT_TYPE=page
TARGET_FIELD_ID=sections

RESOLVE_MODE=identifier
LINKED_CONTENT_TYPE=section
LINKED_IDENTIFIER_FIELD=slug
CSV_PATH=./homepage-sections.csv

MODE=replace
PUBLISH=true
DRY_RUN=true
```

#### Example 2: Add articles to a category (merge mode)

```env
TARGET_ENTRY_ID=category123
TARGET_FIELD_ID=articles

RESOLVE_MODE=tag
LINKED_CONTENT_TYPE=article
LINKED_TAG_ID=featured

MODE=merge
PUBLISH=false
DRY_RUN=true
```

#### Example 3: Link components by internal name

```env
TARGET_ENTRY_SLUG=landing-page-2024
TARGET_CONTENT_TYPE=landingPage
TARGET_FIELD_ID=components

RESOLVE_MODE=identifier
LINKED_CONTENT_TYPE=component
LINKED_IDENTIFIER_FIELD=internalName
CSV_PATH=./components.csv

MODE=replace
PUBLISH=true
DRY_RUN=true
```

## Understanding the Output

### Dry Run Output

```
Target entry: abc123xyz
Resolved linked entries: 5
[DRY_RUN] Would set sections to 5 links on entry abc123xyz
```

### Actual Run Output

```
Target entry: abc123xyz
Resolved linked entries: 5
Updated entry abc123xyz: sections = 5 links
Published v42
```

### With Warnings

```
Resolving via cdn.contentful.com: content_type=section fields.slug[in]=hero|features|cta|footer
Unresolved identifiers (1): footer
Target entry: abc123xyz
Resolved linked entries: 3
Updated entry abc123xyz: sections = 3 links
```

## Modes

### Replace Mode (`MODE=replace`)
- Completely replaces existing references with the new ones
- Use when you want to set the exact list of links

### Merge Mode (`MODE=merge`)
- Adds new references to existing ones
- Removes duplicates automatically
- Use when you want to add to existing links without removing them

## Troubleshooting

### "No identifiers found from CSV_PATH"

- Check that `CSV_PATH` points to the correct file
- Ensure the CSV file contains at least one non-empty line
- Verify the file is readable

### "Unresolved identifiers"

- The script couldn't find entries matching some CSV values
- Check that:
  - The values in your CSV exactly match the field values in Contentful
  - The `LINKED_CONTENT_TYPE` is correct
  - The `LINKED_IDENTIFIER_FIELD` is correct
  - The entries exist and are published (or use `USE_PREVIEW=true`)

### "Missing tokens"

- Ensure `CONTENTFUL_MANAGEMENT_TOKEN` and `CONTENTFUL_DELIVERY_TOKEN` are set
- Verify the tokens are valid and have the correct permissions

### "TARGET_FIELD_ID is required"

- You must specify which reference field to update
- Set `TARGET_FIELD_ID` in your `.env` file

### Field is Read-Only

- Some fields may be read-only in the content model
- Check the field settings in Contentful's web app

## Best Practices

1. **Always start with `DRY_RUN=true`** to preview changes
2. **Test in a non-production environment** first
3. **Back up your content** before bulk operations
4. **Use merge mode carefully** - it never removes existing links
5. **Verify CSV identifiers** match exactly (case-sensitive)
6. **Check unresolved warnings** - they indicate entries that weren't found
7. **Use Preview API** (`USE_PREVIEW=true`) when working with drafts

## Limitations

- Only works with multi-reference fields (not single reference)
- All linked entries must be of the same content type
- CSV resolution is case-sensitive
- Large CSV files (>1000 identifiers) may hit API rate limits

## Support

This is an unofficial sample script provided as-is. For questions about:
- **The script itself**: Review the code or modify it for your needs
- **Contentful APIs**: Consult the [Contentful documentation](https://www.contentful.com/developers/docs/)
- **Your Contentful subscription**: Contact Contentful support through official channels

## License

This sample code is provided as-is without warranty. Use at your own risk.
