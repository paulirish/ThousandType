maxp - Maximum Profile table (OpenType 1.9.1) - Typography | Microsoft Learn

󿄐 **Ask Learn** 

# maxp — Maximum Profile

ﾃ Summarize this article for me

This table establishes the memory requirements for this font. Fonts with CFF or CFF2 outlines must use Version 0.5 of this table, specifying only the numGlyphs field. Fonts with TrueType outlines must use Version 1.0 of this table, where all data is required.

**Version 0.5**

ﾉ **Expand table**

| **Type** | **Name** | **Description** |
|---|---|---|
| Version16Dot16 | version | 0x00005000 for version 0.5 |
| uint16 | numGlyphs | The number of glyphs in the font. |

**Version 1.0**

ﾉ **Expand table**

| **Type** | **Name** | **Description** |
|---|---|---|
| Version16Dot16 | version | 0x00010000 for version 1.0. |
| uint16 | numGlyphs | The number of glyphs in the font. |
| uint16 | maxPoints | Maximum points in a non-composite glyph. |
| uint16 | maxContours | Maximum contours in a non-composite glyph. |
| uint16 | maxCompositePoints | Maximum points in a composite glyph. |
| uint16 | maxCompositeContours | Maximum contours in a composite glyph. |
| uint16 | maxZones | 1 if instructions do not use the twilight zone (Z0), or 2 if instructions do use Z0; should be set to 2 in most cases. |
| uint16 | maxTwilightPoints | Maximum points used in Z0. |
| uint16 | maxStorage | Number of Storage Area locations. |
| uint16 | maxFunctionDefs | Number of FDEFs, equal to the highest function number + 1. |
| uint16 | maxInstructionDefs | Number of IDEFs. |
| uint16 | maxStackElements | Maximum stack depth across Font Program (['fpgm' table](https://learn.microsoft.com/en-us/typography/opentype/spec/fpgm)), CVT Program (['prep' table](https://learn.microsoft.com/en-us/typography/opentype/spec/prep)) and all glyph instructions (in the ['glyf' table](https://learn.microsoft.com/en-us/typography/opentype/spec/glyf)). |
| uint16 | maxSizeOfInstructions | Maximum byte count for glyph instructions. |
| uint16 | maxComponentElements | Maximum number of components referenced at “top level” for any composite glyph. |
| uint16 | maxComponentDepth | Maximum levels of recursion; 1 for simple components. |

Reading mode disabled ６ **Collaborate with us on GitHub** The source for this content can be found on GitHub, where you can also create and review issues and pull requests. For more information, see [our contributor guide](https://learn.microsoft.com/contribute/content/).

**OpenType specification
							 feedback**

OpenType specification
							 is an open source project. Select a link to provide feedback:

[ Open a documentation issue](https://github.com/MicrosoftDocs/typography-issues/issues/new?template=opentype-docs-feedback.yml&pageUrl=https%3A%2F%2Flearn.microsoft.com%2Fen-us%2Ftypography%2Fopentype%2Fspec%2Fmaxp&pageQueryParams=&contentSourceUrl=https%3A%2F%2Fgithub.com%2FMicrosoftDocs%2Ftypography%2Fblob%2Flive%2Ftypographydocs%2Fopentype%2Fspec%2Fmaxp.md&documentVersionIndependentId=dea9fd4f-3a60-fa9a-e7c2-cf9c0f04bd50&platformId=1ece4f9b-0cc1-bac3-cc03-10323e7e7759&feedback=%0A%0A%5BEnter+feedback+here%5D%0A&author=%40PeterCon&metadata=*+ID%3A+a6f198f8-04dd-6617-1a83-35065b2a9ad9%0A*+PlatformId%3A+1ece4f9b-0cc1-bac3-cc03-10323e7e7759+%0A*+Service%3A+**typography**) [ Provide product feedback](https://github.com/MicrosoftDocs/typography-issues/issues/new?template=opentype-docs-feedback.yml)

* **Last updated on 12/08/2021**
