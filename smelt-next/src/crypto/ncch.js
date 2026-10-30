/**
 * Smelt Next — NCCH / NCSD parser + AES-CTR decrypt + NoCrypto forge
 */

import { GlobalKeyManager, KeyManager } from './keys.js';
import { AESEngine } from './aes-engine.js';

export const NCCH_MAGIC = 0x4843434e;
export const NCSD_MAGIC = 0x4453434e;

const FLAG_FIXED_CRYPTO = 0x01;
const FLAG_NO_CRYPTO = 0x04;
const FLAG_SEED_CRYPTO = 0x20;

const SECTION_EXHEADER = 1;
const SECTION_EXEFS = 2;
const SECTION_ROMFS = 3;

export class NCCHReader {
  static readUInt32LE(buffer, offset = 0) {
    if (buffer instanceof DataView) return buffer.getUint32(offset, true);
    return (
      (buffer[offset] |
        (buffer[offset + 1] << 8) |
        (buffer[offset + 2] << 16) |
        (buffer[offset + 3] << 24)) >>> 0
    );
  }

  static readUInt64LE(buffer, offset = 0) {
    if (buffer instanceof DataView) return buffer.getBigUint64(offset, true);
    const low = BigInt(this.readUInt32LE(buffer, offset));
    const high = BigInt(this.readUInt32LE(buffer, offset + 4));
    return (high << 32n) | low;
  }

  static bytesToHex(bytes, reverse = false) {
    const arr = reverse ? Array.from(bytes).reverse() : Array.from(bytes);
    return arr.map((b) => b.toString(16).padStart(2, '0').toUpperCase()).join('');
  }

  static bytesToAscii(bytes) {
    let str = '';
    for (let i = 0; i < bytes.length; i++) {
      if (bytes[i] === 0) break;
      if (bytes[i] >= 32 && bytes[i] <= 126) str += String.fromCharCode(bytes[i]);
    }
    return str.trim();
  }

  static isPrintableBlock(bytes) {
    if (!bytes || !bytes.length) return false;
    let n = 0;
    for (let i = 0; i < bytes.length; i++) {
      const b = bytes[i];
      if ((b >= 0x20 && b < 0x7f) || b === 0) n++;
    }
    return n / bytes.length >= 0.85;
  }

  static isValidRomFSMagic(bytes) {
    return (
      bytes.length >= 4 &&
      bytes[0] === 0x49 &&
      bytes[1] === 0x56 &&
      bytes[2] === 0x46 &&
      bytes[3] === 0x43
    );
  }

  static isValidExeFSHeader(bytes) {
    if (!bytes || bytes.length < 0x80) return false;
    for (let slot = 0; slot < 8; slot++) {
      const nameOff = slot * 16;
      let hasChar = false;
      let validName = true;
      for (let i = 0; i < 8; i++) {
        const c = bytes[nameOff + i];
        if (c === 0) break;
        if (c < 0x20 || c > 0x7e) {
          validName = false;
          break;
        }
        hasChar = true;
      }
      if (hasChar && validName) return true;
    }
    return false;
  }

  static async sha256Matches(buffer, expectedHash) {
    if (!expectedHash || expectedHash.every((b) => b === 0)) return true;
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', buffer));
    if (digest.length !== expectedHash.length) return false;
    for (let i = 0; i < digest.length; i++) {
      if (digest[i] !== expectedHash[i]) return false;
    }
    return true;
  }

  static async ncchSectionsLookPlain(file, ncch, ncchOffset) {
    const fileSize = file.size;
    let verifiedCount = 0;

    if (ncch.exHeaderSize > 0) {
      const hashLen = Math.min(ncch.exHeaderHashLen || 0x400, 0x400);
      if (ncchOffset + 0x200 + hashLen > fileSize) return false;
      const exHdrBuf = await file.slice(ncchOffset + 0x200, ncchOffset + 0x200 + hashLen).arrayBuffer();
      const probe = new Uint8Array(exHdrBuf, 0, Math.min(16, exHdrBuf.byteLength));
      if (!this.isPrintableBlock(probe)) return false;
      if (ncch.exHeaderHash && ncch.exHeaderHash.some((b) => b !== 0)) {
        if (!(await this.sha256Matches(exHdrBuf, ncch.exHeaderHash))) return false;
        verifiedCount++;
      }
    }

    if (ncch.exeFsSize > 0) {
      const exeFsStart = ncchOffset + ncch.exeFsOffset;
      if (exeFsStart + 0x200 > fileSize) return false;
      const probe = new Uint8Array(
        await file.slice(exeFsStart, exeFsStart + 0x200).arrayBuffer()
      );
      if (!this.isValidExeFSHeader(probe)) return false;
      if (ncch.exeFsHashRegionSize > 0) {
        if (exeFsStart + ncch.exeFsHashRegionSize > fileSize) return false;
        const hashBuf = await file.slice(exeFsStart, exeFsStart + ncch.exeFsHashRegionSize).arrayBuffer();
        if (ncch.exeFsSuperblockHash && ncch.exeFsSuperblockHash.some((b) => b !== 0)) {
          if (!(await this.sha256Matches(hashBuf, ncch.exeFsSuperblockHash))) return false;
          verifiedCount++;
        }
      }
      const payloadMax = ncch.exeFsSize - 0x200;
      for (let i = 0; i < 10; i++) {
        const base = i * 16;
        if (probe[base] === 0) continue;
        const dv = new DataView(probe.buffer, probe.byteOffset + base, 16);
        const entryOffset = dv.getUint32(8, true);
        const entrySize = dv.getUint32(12, true);
        if (entrySize === 0) continue;
        if (entryOffset + entrySize > payloadMax || exeFsStart + 0x200 + entryOffset + entrySize > fileSize) {
          return false;
        }
        const hashOffset = 0x200 - (i + 1) * 0x20;
        const expectedHash = probe.slice(hashOffset, hashOffset + 0x20);
        if (expectedHash.some((b) => b !== 0)) {
          const entryBuf = await file.slice(
            exeFsStart + 0x200 + entryOffset,
            exeFsStart + 0x200 + entryOffset + entrySize
          ).arrayBuffer();
          if (!(await this.sha256Matches(entryBuf, expectedHash))) return false;
          verifiedCount++;
        }
      }
    }

    if (ncch.romFsSize > 0) {
      const romFsStart = ncchOffset + ncch.romFsOffset;
      if (romFsStart + 4 > fileSize) return false;
      const probe = new Uint8Array(
        await file.slice(romFsStart, romFsStart + 4).arrayBuffer()
      );
      if (!this.isValidRomFSMagic(probe)) return false;
      if (ncch.romFsHashRegionSize > 0) {
        if (romFsStart + ncch.romFsHashRegionSize > fileSize) return false;
        const hashBuf = await file.slice(romFsStart, romFsStart + ncch.romFsHashRegionSize).arrayBuffer();
        if (ncch.romFsSuperblockHash && ncch.romFsSuperblockHash.some((b) => b !== 0)) {
          if (!(await this.sha256Matches(hashBuf, ncch.romFsSuperblockHash))) return false;
          verifiedCount++;
        }
      }
    }

    return verifiedCount > 0;
  }

  static parseFlags(flagBytes, ncchVersion = 0) {
    const cryptoMethod = flagBytes[2];
    const blockSizeLog = Math.min(flagBytes[6] || 0, 16);
    const mediaUnit = ncchVersion === 1 ? 1 : 512 << blockSizeLog;
    return {
      cryptoMethod,
      blockSizeLog,
      mediaUnit,
      noCrypto: (flagBytes[7] & FLAG_NO_CRYPTO) !== 0,
      fixedCrypto: (flagBytes[7] & FLAG_FIXED_CRYPTO) !== 0,
      seedCrypto: (flagBytes[7] & FLAG_SEED_CRYPTO) !== 0
    };
  }

  static parseNCCHHeader(headerBytes, containerOffset = 0) {
    if (headerBytes.length < 0x200) return null;
    const view = new DataView(headerBytes.buffer, headerBytes.byteOffset, headerBytes.byteLength);
    if (this.readUInt32LE(view, 0x100) !== NCCH_MAGIC) return null;

    const version = headerBytes[0x112] | (headerBytes[0x113] << 8);
    const flags = headerBytes.slice(0x188, 0x190);
    const parsed = this.parseFlags(flags, version);
    const { mediaUnit } = parsed;
    const exHeaderSizeField = this.readUInt32LE(view, 0x180);

    // ExHeader @ +0x200; encrypted block = ExHeader + AccessDesc (0x400 + 0x400)
    const exHeaderSize = exHeaderSizeField > 0 ? 0x800 : 0;
    const exeFsOffset = this.readUInt32LE(view, 0x1a0) * mediaUnit;
    const exeFsSize = this.readUInt32LE(view, 0x1a4) * mediaUnit;
    const exeFsHashRegionSize = this.readUInt32LE(view, 0x1a8) * mediaUnit;
    const romFsOffset = this.readUInt32LE(view, 0x1b0) * mediaUnit;
    const romFsSize = this.readUInt32LE(view, 0x1b4) * mediaUnit;
    const romFsHashRegionSize = this.readUInt32LE(view, 0x1b8) * mediaUnit;

    return {
      containerOffset,
      keyY: headerBytes.slice(0, 0x10),
      partitionId: headerBytes.slice(0x108, 0x110),
      programId: headerBytes.slice(0x118, 0x120),
      titleId: this.bytesToHex(headerBytes.slice(0x118, 0x120), true),
      productCode: this.bytesToAscii(headerBytes.slice(0x150, 0x160)) || 'CTR-N-3DS',
      makerCode: this.bytesToAscii(headerBytes.slice(0x110, 0x112)) || '00',
      version,
      flags,
      ...parsed,
      exHeaderOffset: 0x200,
      exHeaderSize,
      exHeaderHashLen: exHeaderSizeField,
      exHeaderHash: headerBytes.slice(0x160, 0x180),
      exeFsOffset,
      exeFsSize,
      exeFsHashRegionSize,
      exeFsSuperblockHash: headerBytes.slice(0x1c0, 0x1e0),
      romFsOffset,
      romFsSize,
      romFsHashRegionSize,
      romFsSuperblockHash: headerBytes.slice(0x1e0, 0x200)
    };
  }

  /**
   * Build non-overlapping decrypt regions inside one NCCH partition.
   */
  static buildDecryptSections(ncch, partitionEnd) {
    const base = ncch.containerOffset;
    const bound = (kind, offset, size) => {
      if (size <= 0) return null;
      if (offset < base || offset + size > partitionEnd) {
        throw new Error(
          `NCCH ${kind} section (0x${offset.toString(16)}..0x${(offset + size).toString(16)}) exceeds partition boundary (0x${partitionEnd.toString(16)}).`
        );
      }
      return { offset, size };
    };

    const raw = [];

    if (ncch.exHeaderSize > 0) {
      const r = bound('ExHeader', base + ncch.exHeaderOffset, ncch.exHeaderSize);
      if (r) {
        raw.push({
          ...r,
          kind: 'exheader',
          sectionType: SECTION_EXHEADER,
          sectionOffsetBytes: 0,
          absoluteRegionOffset: ncch.exHeaderOffset,
          usePrimaryKey: true
        });
      }
    }

    if (ncch.exeFsSize > 0) {
      const r = bound('ExeFS', base + ncch.exeFsOffset, ncch.exeFsSize);
      if (r) {
        raw.push({
          ...r,
          kind: 'exefs',
          sectionType: SECTION_EXEFS,
          sectionOffsetBytes: 0,
          absoluteRegionOffset: ncch.exeFsOffset,
          usePrimaryKey: true,
          splitAt: 0x200
        });
      }
    }

    if (ncch.romFsSize > 0) {
      const r = bound('RomFS', base + ncch.romFsOffset, ncch.romFsSize);
      if (r) {
        raw.push({
          ...r,
          kind: 'romfs',
          sectionType: SECTION_ROMFS,
          sectionOffsetBytes: 0,
          absoluteRegionOffset: ncch.romFsOffset,
          usePrimaryKey: false
        });
      }
    }

    raw.sort((a, b) => a.offset - b.offset);

    const sections = [];
    for (const sec of raw) {
      if (!sections.length) {
        sections.push(sec);
        continue;
      }
      const prev = sections[sections.length - 1];
      const prevEnd = prev.offset + prev.size;
      if (sec.offset < prevEnd) {
        throw new Error(
          `Overlapping NCCH sections (${prev.kind} ends at 0x${prevEnd.toString(16)}, ${sec.kind} starts at 0x${sec.offset.toString(16)}).`
        );
      }
      sections.push(sec);
    }

    return sections;
  }

  static async analyzeFile(file) {
    const fileSize = file.size;
    if (fileSize < 0x200) {
      return { status: 'invalid', message: 'File is too small to be a valid 3DS container.' };
    }

    const headerBuf = await file.slice(0, 0x200).arrayBuffer();
    const view = new DataView(headerBuf);
    const magic0x100 = this.readUInt32LE(view, 0x100);
    const isNCSD = magic0x100 === NCSD_MAGIC;
    const partitions = [];
    let partition0Offset = 0;

    if (isNCSD) {
      for (let p = 0; p < 8; p++) {
        const offsetSectors = this.readUInt32LE(view, 0x120 + p * 8);
        const lengthSectors = this.readUInt32LE(view, 0x120 + p * 8 + 4);
        if (offsetSectors > 0 && lengthSectors > 0) {
          partitions.push({
            index: p,
            offsetSectors,
            lengthSectors,
            byteOffset: offsetSectors * 0x200,
            byteLength: lengthSectors * 0x200
          });
        }
      }
      if (partitions.length) partition0Offset = partitions[0].byteOffset;
    } else {
      partitions.push({
        index: 0,
        offsetSectors: 0,
        lengthSectors: Math.floor(fileSize / 512),
        byteOffset: 0,
        byteLength: fileSize
      });
    }

    const p0Data = new Uint8Array(await file.slice(partition0Offset, partition0Offset + 0x200).arrayBuffer());
    const ncch = this.parseNCCHHeader(p0Data, partition0Offset);
    if (!ncch) {
      return { status: 'invalid', message: 'Missing valid NCCH signature in primary partition.' };
    }

    let isPlain = ncch.noCrypto;
    if (!isPlain) {
      isPlain = await this.ncchSectionsLookPlain(file, ncch, partition0Offset);
    }

    let analysisState = 'decrypt';
    let stateExplanation = '';
    if (ncch.noCrypto) {
      analysisState = 'clean';
      stateExplanation = 'ROM is fully decrypted with NoCrypto flag active.';
    } else if (isPlain) {
      analysisState = 'patch';
      stateExplanation = 'Partitions are plaintext but NoCrypto (0x18F) is unset. Instant header forge.';
    } else {
      analysisState = 'decrypt';
      const seedNote = ncch.seedCrypto ? ' Seed crypto title (seeddb bundled).' : '';
      stateExplanation = `Encrypted NCCH (${KeyManager.cryptoMethodName(ncch.cryptoMethod)}).${seedNote}`;
    }

    return {
      status: 'valid',
      isNCSD,
      titleId: ncch.titleId,
      productCode: ncch.productCode,
      makerCode: ncch.makerCode,
      analysisState,
      stateExplanation,
      noCrypto: ncch.noCrypto,
      fixedCrypto: ncch.fixedCrypto,
      seedCrypto: ncch.seedCrypto,
      cryptoType: ncch.cryptoMethod,
      mediaUnit: ncch.mediaUnit,
      partitions,
      layout: {
        partition0Offset,
        exHeaderOffset: partition0Offset + ncch.exHeaderOffset,
        exHeaderSize: ncch.exHeaderSize,
        mediaUnit: ncch.mediaUnit
      }
    };
  }

  static async resolveSectionKey(ncch, usePrimarySlot) {
    if (ncch.fixedCrypto) {
      const key = new Uint8Array(16);
      if ((ncch.programId[4] & 0x10) !== 0x10) key.fill(0xff);
      return AESEngine.importAESCTRKey(key);
    }

    let keyY = ncch.keyY;
    if (ncch.seedCrypto) {
      const seed = GlobalKeyManager.getSeed(ncch.titleId);
      if (!seed) {
        throw new Error(
          `Seed crypto ROM (${ncch.titleId}) is missing from bundled seeddb.bin. Update Smelt or replace assets/seeddb.bin.`
        );
      }
      keyY = await KeyManager.deriveSeedKeyY(ncch.keyY, seed);
    }

    const keyX = usePrimarySlot
      ? KeyManager.SLOT0X2C_KEYX
      : KeyManager.keyXForCryptoMethod(ncch.cryptoMethod);
    return AESEngine.importAESCTRKey(KeyManager.generateNormalKey(keyX, keyY));
  }

  static async decryptSectionChunked(file, offset, length, cryptoKey, baseCounter, onBytes, intraBlockOffset = 0) {
    const CHUNK_SIZE = 8 * 1024 * 1024;
    const parts = [];
    const alignedOffset = offset - intraBlockOffset;
    const totalLen = length + intraBlockOffset;
    for (let current = 0; current < totalLen; current += CHUNK_SIZE) {
      const chunkSize = Math.min(CHUNK_SIZE, totalLen - current);
      const chunkData = new Uint8Array(
        await file.slice(alignedOffset + current, alignedOffset + current + chunkSize).arrayBuffer()
      );
      const counter = AESEngine.incrementCounter(baseCounter, Math.floor(current / 16));
      let decrypted = new Uint8Array(await AESEngine.decryptChunk(cryptoKey, counter, chunkData));
      if (current === 0 && intraBlockOffset > 0) {
        decrypted = decrypted.subarray(intraBlockOffset);
      }
      parts.push(decrypted);
      if (onBytes) onBytes(decrypted.byteLength);
    }
    return new Blob(parts);
  }

  static async decryptExeFsSection(file, section, ncch, key2C, keySec, onBytes) {
    const split = section.splitAt || 0;
    const headerLen = Math.min(split, section.size);
    const ctr = KeyManager.generateNCCHCounter(
      ncch.partitionId,
      SECTION_EXEFS,
      ncch.version,
      section.sectionOffsetBytes,
      section.absoluteRegionOffset
    );

    const patches = [];
    let exeFsHeader = null;
    if (headerLen > 0) {
      const blob = await this.decryptSectionChunked(
        file, section.offset, headerLen, key2C, ctr, onBytes
      );
      exeFsHeader = new Uint8Array(await blob.slice(0, Math.min(0x200, headerLen)).arrayBuffer());
      if (headerLen >= 0x80 && !this.isValidExeFSHeader(exeFsHeader)) {
        throw new Error(
          `ExeFS decrypt failed for ${ncch.titleId}. Check keys/seeddb or try the macOS Smelt build.`
        );
      }
      patches.push({ offset: section.offset, size: headerLen, blob });
    }

    if (section.size > headerLen) {
      const payloadSize = section.size - headerLen;
      if (!exeFsHeader || keySec === key2C) {
        const restCtr = AESEngine.incrementCounter(ctr, Math.floor(headerLen / 16));
        const blob = await this.decryptSectionChunked(
          file,
          section.offset + headerLen,
          payloadSize,
          keySec,
          restCtr,
          onBytes
        );
        patches.push({
          offset: section.offset + headerLen,
          size: payloadSize,
          blob
        });
      } else {
        const entries = [];
        for (let i = 0; i < 10; i++) {
          const base = i * 16;
          if (base + 16 > exeFsHeader.length) break;
          let name = '';
          for (let j = 0; j < 8; j++) {
            const c = exeFsHeader[base + j];
            if (c === 0) break;
            name += String.fromCharCode(c);
          }
          const dv = new DataView(exeFsHeader.buffer, exeFsHeader.byteOffset + base, 16);
          const entryOffset = dv.getUint32(8, true);
          const entrySize = dv.getUint32(12, true);
          if (!name || entrySize === 0) continue;
          if (entryOffset + entrySize > payloadSize) {
            throw new Error(`ExeFS entry "${name}" exceeds ExeFS section size.`);
          }
          entries.push({
            name,
            offset: entryOffset,
            size: entrySize,
            usePrimaryKey: name === 'icon' || name === 'banner'
          });
        }

        entries.sort((a, b) => a.offset - b.offset);
        let cursor = 0;
        for (const entry of entries) {
          if (entry.offset > cursor) {
            const gapLen = entry.offset - cursor;
            const gapStart = headerLen + cursor;
            const gapIntra = gapStart % 16;
            const gapCtr = AESEngine.incrementCounter(ctr, Math.floor(gapStart / 16));
            const gapBlob = await this.decryptSectionChunked(
              file,
              section.offset + gapStart,
              gapLen,
              keySec,
              gapCtr,
              onBytes,
              gapIntra
            );
            patches.push({
              offset: section.offset + gapStart,
              size: gapLen,
              blob: gapBlob
            });
          }
          const entryKey = entry.usePrimaryKey ? key2C : keySec;
          const entryStart = headerLen + entry.offset;
          const entryIntra = entryStart % 16;
          const entryCtr = AESEngine.incrementCounter(ctr, Math.floor(entryStart / 16));
          const entryBlob = await this.decryptSectionChunked(
            file,
            section.offset + entryStart,
            entry.size,
            entryKey,
            entryCtr,
            onBytes,
            entryIntra
          );
          patches.push({
            offset: section.offset + entryStart,
            size: entry.size,
            blob: entryBlob
          });
          cursor = entry.offset + entry.size;
        }
        if (cursor < payloadSize) {
          const tailLen = payloadSize - cursor;
          const tailStart = headerLen + cursor;
          const tailIntra = tailStart % 16;
          const tailCtr = AESEngine.incrementCounter(ctr, Math.floor(tailStart / 16));
          const tailBlob = await this.decryptSectionChunked(
            file,
            section.offset + tailStart,
            tailLen,
            keySec,
            tailCtr,
            onBytes,
            tailIntra
          );
          patches.push({
            offset: section.offset + tailStart,
            size: tailLen,
            blob: tailBlob
          });
        }
      }
    }
    return patches;
  }

  static async collectNCCHPatches(file, ncchOffset, onBytes, log, partitionLength = null) {
    const fileSize = file.size;
    if (ncchOffset + 0x200 > fileSize) return { patches: [], patched: false, decrypted: false };

    const header = new Uint8Array(await file.slice(ncchOffset, ncchOffset + 0x200).arrayBuffer());
    const ncch = this.parseNCCHHeader(header, ncchOffset);
    if (!ncch) return { patches: [], patched: false, decrypted: false };
    if (ncch.noCrypto) return { patches: [], patched: false, decrypted: false };

    const declaredLen = partitionLength != null ? partitionLength : (ncch.contentSizeBytes || (fileSize - ncchOffset));
    const partitionEnd = Math.min(fileSize, ncchOffset + declaredLen);

    const patches = [];
    const alreadyPlain = await this.ncchSectionsLookPlain(file, ncch, ncchOffset);

    if (!alreadyPlain) {
      if (log) {
        log(
          `Decrypting NCCH @ 0x${ncchOffset.toString(16).toUpperCase()} (${KeyManager.cryptoMethodName(ncch.cryptoMethod)}${ncch.seedCrypto ? ', seed' : ''})`
        );
      }

      const key2C = await this.resolveSectionKey(ncch, true);
      const keySec =
        ncch.cryptoMethod !== 0 && !ncch.fixedCrypto
          ? await this.resolveSectionKey(ncch, false)
          : key2C;

      const sections = this.buildDecryptSections(ncch, partitionEnd);
      if (!sections.length && log) {
        log('No decryptable NCCH sections found (empty ExHeader/ExeFS/RomFS). Flag patch only.', 'warn');
      }

      for (const section of sections) {
        if (section.kind === 'exefs') {
          patches.push(...(await this.decryptExeFsSection(file, section, ncch, key2C, keySec, onBytes)));
          continue;
        }

        const ctr = KeyManager.generateNCCHCounter(
          ncch.partitionId,
          section.sectionType,
          ncch.version,
          section.sectionOffsetBytes,
          section.absoluteRegionOffset
        );
        const key = section.usePrimaryKey ? key2C : keySec;
        const blob = await this.decryptSectionChunked(
          file, section.offset, section.size, key, ctr, onBytes
        );

        if (section.kind === 'exheader') {
          const check = new Uint8Array(await blob.slice(0, 16).arrayBuffer());
          if (!this.isPrintableBlock(check)) {
            throw new Error(
              `AES-CTR produced garbage for ${ncch.titleId}. Seed title may be missing from bundled seeddb.bin.`
            );
          }
        }

        if (section.kind === 'romfs') {
          const check = new Uint8Array(await blob.slice(0, 4).arrayBuffer());
          if (!this.isValidRomFSMagic(check)) {
            throw new Error(
              `RomFS decrypt failed for ${ncch.titleId}. Check keys/seeddb or try the macOS Smelt build.`
            );
          }
        }

        patches.push({ offset: section.offset, size: section.size, blob });
      }
    } else if (log) {
      log(`NCCH @ 0x${ncchOffset.toString(16).toUpperCase()} is plaintext — patching NoCrypto only.`);
    }

    const patchedFlags = new Uint8Array(ncch.flags);
    patchedFlags[7] |= FLAG_NO_CRYPTO;
    patches.push({ offset: ncchOffset + 0x188, size: 8, blob: patchedFlags });
    return { patches, patched: true, decrypted: !alreadyPlain };
  }

  static coalescePatches(patches) {
    const sorted = [...patches].sort((a, b) => a.offset - b.offset);
    const out = [];

    for (const patch of sorted) {
      if (!out.length) {
        out.push({ ...patch });
        continue;
      }

      const prev = out[out.length - 1];
      const prevEnd = prev.offset + prev.size;

      if (patch.offset >= prevEnd) {
        out.push({ ...patch });
        continue;
      }

      if (patch.offset + patch.size <= prevEnd) continue;

      const trim = prevEnd - patch.offset;
      out.push({
        offset: prevEnd,
        size: patch.size - trim,
        blob: patch.blob.slice(trim)
      });
    }

    return out;
  }

  static stitchPatches(file, patches) {
    const merged = this.coalescePatches(patches);
    const blobParts = [];
    let currentOffset = 0;

    for (const patch of merged) {
      if (patch.offset > currentOffset) {
        blobParts.push(file.slice(currentOffset, patch.offset));
      }
      blobParts.push(patch.blob);
      currentOffset = patch.offset + patch.size;
    }

    if (currentOffset < file.size) {
      blobParts.push(file.slice(currentOffset, file.size));
    }

    return new Blob(blobParts, { type: 'application/octet-stream' });
  }

  static async listNCCHPartitions(file) {
    const headerBuf = await file.slice(0, 0x200).arrayBuffer();
    const view = new DataView(headerBuf);
    const magic0x100 = this.readUInt32LE(view, 0x100);
    const fileSize = file.size;
    const partitions = [];
    const seen = new Set();

    if (magic0x100 === NCSD_MAGIC) {
      for (let p = 0; p < 8; p++) {
        const offsetSectors = this.readUInt32LE(view, 0x120 + p * 8);
        const sizeSectors = this.readUInt32LE(view, 0x120 + p * 8 + 4);
        if (!offsetSectors || !sizeSectors) continue;
        const partitionOffset = offsetSectors * 0x200;
        const partitionLength = sizeSectors * 0x200;
        if (partitionOffset + 0x200 > fileSize) continue;

        const pMagic = this.readUInt32LE(
          new DataView(await file.slice(partitionOffset + 0x100, partitionOffset + 0x104).arrayBuffer()),
          0
        );
        if (pMagic === NCCH_MAGIC && !seen.has(partitionOffset)) {
          seen.add(partitionOffset);
          partitions.push({ offset: partitionOffset, length: partitionLength });
        }
      }
    } else if (magic0x100 === NCCH_MAGIC) {
      partitions.push({ offset: 0, length: fileSize });
    } else {
      throw new Error('Not a valid NCSD (.3ds/.cci) or NCCH container.');
    }

    return partitions;
  }

  static async listNCCHPartitionOffsets(file) {
    const partitions = await this.listNCCHPartitions(file);
    return partitions.map((p) => p.offset);
  }

  static async patchAllPartitions(file, onProgress = () => {}, log = null) {
    const partitions = await this.listNCCHPartitions(file);
    if (!partitions.length) {
      throw new Error('No valid NCCH partitions found in container.');
    }
    const allPatches = [];
    let patchedCount = 0;
    let decryptedAny = false;
    let bytesDone = 0;
    const hint = Math.max(file.size * 0.85, 1);
    const onBytes = (n) => {
      bytesDone += n;
      onProgress(Math.min(95, Math.floor((bytesDone / hint) * 90) + 5));
    };

    for (const part of partitions) {
      const result = await this.collectNCCHPatches(file, part.offset, onBytes, log, part.length);
      if (result.patched) {
        allPatches.push(...result.patches);
        patchedCount++;
        if (result.decrypted) decryptedAny = true;
      }
    }

    if (!allPatches.length) {
      onProgress(100);
      return { resultBlob: file, patchedCount: 0, wasClean: true, decrypted: false };
    }

    onProgress(98);
    const resultBlob = this.stitchPatches(file, allPatches);
    onProgress(100);
    return { resultBlob, patchedCount, wasClean: false, decrypted: decryptedAny };
  }
}
