// Speaks standard input: osascript -l JavaScript speak.js <this file> <voice id> <language> [volume 0-1]
ObjC.import('AVFoundation')
ObjC.import('Foundation')
ObjC.bindFunction('flock', ['int', ['int', 'int']])

function run([self, id, language, volume]) {
  const input = $.NSFileHandle.fileHandleWithStandardInput.readDataToEndOfFile
  const text = $.NSString.alloc.initWithDataEncoding(input, $.NSUTF8StringEncoding)
  const wanted = $.AVSpeechSynthesisVoice.voiceWithIdentifier(id)
  // Not every Mac has it: the Mac's own voice of the language stands in.
  const voice = wanted.isNil() ? $.AVSpeechSynthesisVoice.voiceWithLanguage(language) : wanted
  if (voice.isNil()) throw new Error(`no voice: ${id}, ${language}`)
  // Two conversations never talk at once: the lock ends with this process.
  const lock = $.NSFileHandle.fileHandleForReadingAtPath(self)
  $.flock(lock.fileDescriptor, 2)
  const said = $.AVSpeechUtterance.speechUtteranceWithString(text)
  said.voice = voice
  if (volume !== undefined) said.volume = Number(volume)
  const speaker = $.AVSpeechSynthesizer.alloc.init
  speaker.speakUtterance(said)
  do {
    $.NSRunLoop.currentRunLoop.runUntilDate($.NSDate.dateWithTimeIntervalSinceNow(0.1))
  } while (speaker.speaking)
}
