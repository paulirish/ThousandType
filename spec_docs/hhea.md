hhea - Horizontal header table (OpenType 1.9.1) - Typography | Microsoft Learn

󿄐 **Ask Learn** 

# hhea — Horizontal Header Table

ﾃ Summarize this article for me

This table contains information for horizontal layout. The values in the minRightSidebearing, minLeftSideBearing and xMaxExtent should be computed using **only** glyphs that have contours. Glyphs with no contours should be ignored for the purposes of these calculations. All reserved areas must be set to 0.

ﾉ **Expand table**

| **Type** | **Name** | **Description** |
|---|---|---|
| uint16 | majorVersion | Major version number of the horizontal header table — set to 1. |
| uint16 | minorVersion | Minor version number of the horizontal header table — set to 0. |
| FWORD | ascender | Typographic ascent—see remarks below. |
| FWORD | descender | Typographic descent—see remarks below. |
| FWORD | lineGap | Typographic line gap. Negative lineGap values are treated as zero in some legacy platform implementations. |
| UFWORD | advanceWidthMax | Maximum advance width value in 'hmtx' table. |
| FWORD | minLeftSideBearing | Minimum left sidebearing value in 'hmtx' table for glyphs with contours (empty glyphs should be ignored). |
| FWORD | minRightSideBearing | Minimum right sidebearing value; calculated as min(aw - (lsb + xMax - xMin)) for glyphs with contours (empty glyphs should be ignored). |
| FWORD | xMaxExtent | Max(lsb + (xMax - xMin)). |
| int16 | caretSlopeRise | Used to calculate the slope of the cursor (rise/run); 1 for vertical. |
| int16 | caretSlopeRun | 0 for vertical. |
| int16 | caretOffset | The amount by which a slanted highlight on a glyph needs to be shifted to produce the best appearance. Set to 0 for non-slanted fonts |
| int16 | (reserved) | set to 0 |
| int16 | (reserved) | set to 0 |
| int16 | (reserved) | set to 0 |
| int16 | (reserved) | set to 0 |
| int16 | metricDataFormat | 0 for current format. |
| uint16 | numberOfHMetrics | Number of hMetric entries in 'hmtx' table |

The ascender, descender and linegap values in this table are Apple specific; see [Apple's specification](http://developer.apple.com/fonts/TrueType-Reference-Manual/RM06/Chap6hhea.html) for details regarding Apple platforms. The [sTypoAscender](https://learn.microsoft.com/en-us/typography/opentype/spec/os2#stypoascender), [sTypoDescender](https://learn.microsoft.com/en-us/typography/opentype/spec/os2#stypodescender) and [sTypoLineGap](https://learn.microsoft.com/en-us/typography/opentype/spec/os2#stypolinegap) fields in the OS/2 table are used on the Windows platform, and are recommended for new text-layout implementations. Font developers should evaluate behavior in target applications that may use fields in this table or in the OS/2 table to ensure consistent layout. See the descriptions of the OS/2 fields for additional details.

[](#hhea-table-and-opentype-font-variations)

# 'hhea' Table and OpenType Font Variations

In a variable font, various font-metric values within the horizontal header table may need to be adjusted for different variation instances. Variation data for 'hhea' entries can be provided in the [metrics variations (MVAR)](https://learn.microsoft.com/en-us/typography/opentype/spec/mvar) table. Different 'hhea' entries are associated with particular variation data in the MVAR table using value tags, as follows:

ﾉ **Expand table**

| **'hhea' entry** | **Tag** |
|---|---|
| caretOffset | 'hcof' |
| caretSlopeRise | 'hcrs' |
| caretSlopeRun | 'hcrn' |

For general information on OpenType Font Variations, see the chapter, [OpenType Font Variations Overview](https://learn.microsoft.com/en-us/typography/opentype/spec/otvaroverview).

Reading mode disabled ６ **Collaborate with us on GitHub** The source for this content can be found on GitHub, where you can also create and review issues and pull requests. For more information, see [our contributor guide](https://learn.microsoft.com/contribute/content/).

**OpenType specification
							 feedback**

OpenType specification
							 is an open source project. Select a link to provide feedback:

[ Open a documentation issue](https://github.com/MicrosoftDocs/typography-issues/issues/new?template=opentype-docs-feedback.yml&pageUrl=https%3A%2F%2Flearn.microsoft.com%2Fen-us%2Ftypography%2Fopentype%2Fspec%2Fhhea&pageQueryParams=&contentSourceUrl=https%3A%2F%2Fgithub.com%2FMicrosoftDocs%2Ftypography%2Fblob%2Flive%2Ftypographydocs%2Fopentype%2Fspec%2Fhhea.md&documentVersionIndependentId=4e00e04a-62a6-f943-a5b4-e5305c06e78c&platformId=2e276dea-208a-6a4d-b557-412dd483dba5&feedback=%0A%0A%5BEnter+feedback+here%5D%0A&author=%40PeterCon&metadata=*+ID%3A+dcd0423a-ccb2-5540-7597-8f1afc794287%0A*+PlatformId%3A+2e276dea-208a-6a4d-b557-412dd483dba5+%0A*+Service%3A+**typography**) [ Provide product feedback](https://github.com/MicrosoftDocs/typography-issues/issues/new?template=opentype-docs-feedback.yml)

* **Last updated on 01/10/2023**
