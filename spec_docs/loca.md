loca - Index-to-location (OpenType 1.9.1) - Typography | Microsoft Learn

󿄐 **Ask Learn** 

# loca — Index to Location

ﾃ Summarize this article for me

The index to location ('loca') table stores an array of offsets to the locations of glyph descriptions in the ['glyf'](https://learn.microsoft.com/en-us/typography/opentype/spec/glyf) table, relative to the beginning of that table. Offsets in the array are referenced by corresponding glyph IDs.

Offsets must be in ascending order, with loca[ **n** ] <= loca[ **n+1** ]. The length of each glyph description is determined by the difference between two consecutive entries: loca[ **n+1** ] - loca[ **n** ]. To compute the length of the last glyph description, there is an extra entry in the offsets array after the entry for the last valid glyph ID. Thus, the number of elements in the offsets array is numGlyphs + 1.

By definition, glyph index zero points to the “missing character” glyph, which is the glyph that is displayed if a character is not found in the font’s ['cmap'](https://learn.microsoft.com/en-us/typography/opentype/spec/cmap) table. A missing character is commonly represented by a blank box or a space. If the font does not contain an outline for this glyph, then the first and second offsets should have the same value. This also applies to any other glyphs without an outline, such as the glyph for the space character: if a glyph has no outline or instructions, then loca[ **n** ] = loca[ **n+1** ].

There are two formats of this table: a short format, and a long format. The format is specified by the indexToLocFormat entry in the ['head'](https://learn.microsoft.com/en-us/typography/opentype/spec/head) table.

**Short format**

ﾉ **Expand table**

| **Type** | **Name** | **Description** |
|---|---|---|
| Offset16 | offsets[numGlyphs + 1] | The local offset divided by 2 is stored. |

**Long format**

ﾉ **Expand table**

| **Type** | **Name** | **Description** |
|---|---|---|
| Offset32 | offsets[numGlyphs + 1] | The actual local offset is stored. |

Reading mode disabled ６ **Collaborate with us on GitHub** The source for this content can be found on GitHub, where you can also create and review issues and pull requests. For more information, see [our contributor guide](https://learn.microsoft.com/contribute/content/).

**OpenType specification
							 feedback**

OpenType specification
							 is an open source project. Select a link to provide feedback:

[ Open a documentation issue](https://github.com/MicrosoftDocs/typography-issues/issues/new?template=opentype-docs-feedback.yml&pageUrl=https%3A%2F%2Flearn.microsoft.com%2Fen-us%2Ftypography%2Fopentype%2Fspec%2Floca&pageQueryParams=&contentSourceUrl=https%3A%2F%2Fgithub.com%2FMicrosoftDocs%2Ftypography%2Fblob%2Flive%2Ftypographydocs%2Fopentype%2Fspec%2Floca.md&documentVersionIndependentId=8afa0adc-50b9-3571-bfe7-32d5efb893a5&platformId=6601b3d3-0090-97f9-085c-94ed5b15d742&feedback=%0A%0A%5BEnter+feedback+here%5D%0A&author=%40PeterCon&metadata=*+ID%3A+30bacf43-af31-8fc8-09cc-f243c0011506%0A*+PlatformId%3A+6601b3d3-0090-97f9-085c-94ed5b15d742+%0A*+Service%3A+**typography**) [ Provide product feedback](https://github.com/MicrosoftDocs/typography-issues/issues/new?template=opentype-docs-feedback.yml)

* **Last updated on 05/31/2024**
