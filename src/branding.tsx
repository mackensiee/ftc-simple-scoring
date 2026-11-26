import ftcBlack from './assets/ftcuk-name-black.png'
import ftcWhite from './assets/ftcuk-name-white.png'
import mtrBlack from './assets/mtr-black.png'
import mtrWhite from './assets/mtr-white.png'

const marks = {
  ftc: { black: ftcBlack, white: ftcWhite, alt: 'FIRST Tech Challenge UK & Ireland', width: 1082, height: 719 },
  mtr: { black: mtrBlack, white: mtrWhite, alt: 'More Than Robots', width: 1466, height: 1438 },
}

export function EventLogo({ mark, variant }: { mark: keyof typeof marks; variant: 'black' | 'white' }) {
  const { alt, width, height } = marks[mark]
  return <img className="event-logo" data-logo={mark} src={marks[mark][variant]} alt={alt} width={width} height={height} />
}
